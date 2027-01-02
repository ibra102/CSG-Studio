import { CadScene } from "../scene.ts";
import { primitiveDefaults } from "../settings.ts";
import { buildRenderMesh } from "../render-mesh.ts";
import { displayGeometry } from "../../components/display-geometry.ts";
import { cube, reverseTriangleWinding } from "../../engine/geometry.ts";
import type { CadCommand, CadOutcome, ObjectId } from "../types.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function equal(actual: unknown, expected: unknown): void {
  check(JSON.stringify(actual) === JSON.stringify(expected), `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
}

function pass(outcome: CadOutcome): Extract<CadOutcome, { ok: true }> {
  check(outcome.ok, outcome.ok ? "" : outcome.message);
  return outcome;
}

function send(scene: CadScene, command: CadCommand) {
  return pass(scene.execute(command));
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

function addCube(scene: CadScene): ObjectId {
  return send(scene, { type: "create", primitive: { kind: "cube", size: 2 }, unit: "mm" }).createdId!;
}

test("CAD commands create all six engine primitives with stable IDs and indexed previews", () => {
  const scene = new CadScene(false);
  const counts = [12, 12, 64, 32, 48, 8];
  Object.values(primitiveDefaults).forEach((primitive, i) => {
    const result = send(scene, { type: "create", unit: "mm", primitive });
    equal(result.createdId, `object-${i + 1}`);
    const object = result.scene.objects.find(model => model.id === result.createdId)!;
    equal(object.triangles, counts[i]);
    check(object.volume > 0 && object.preview.kind === "ready", "An outward solid must produce an indexed preview.");
    equal(object.preview.indices.length, counts[i] * 3);
  });
});

test("display conversion preserves indices, coordinate placement and winding and rejects invalid meshes", () => {
  const mesh = cube();
  mesh.vertices.forEach(point => { point[0] += 100_000; });
  const preview = buildRenderMesh(mesh);
  check(preview.kind === "ready", "Expected visible indexed preview.");
  equal(preview.origin, [100_000, 0, 0]);
  equal(Array.from(preview.indices), mesh.triangles.flat());
  const geometry = displayGeometry(preview);
  equal(geometry.getIndex()?.count, 36);
  equal(geometry.getAttribute("normal").count, 8);
  equal(geometry.getAttribute("position").getX(0) + preview.origin[0], mesh.vertices[0][0]);
  geometry.dispose();
  const reflectedWinding = buildRenderMesh({ ...mesh, triangles: mesh.triangles.map(reverseTriangleWinding) });
  check(reflectedWinding.kind === "ready", "Display accepts either input winding.");
  equal(Array.from(reflectedWinding.indices.slice(0, 3)), reverseTriangleWinding(mesh.triangles[0]));
  equal(buildRenderMesh({ vertices: [], triangles: [] }), { kind: "empty" });
  equal(buildRenderMesh({ vertices: mesh.vertices, triangles: [[0, 1, 1_000]] }).kind, "invalid");
  equal(buildRenderMesh({ vertices: [[NaN, 0, 0]], triangles: [[0, 0, 0]] }).kind, "invalid");
});

test("a side cut through a drilled box keeps a visible solid preview", () => {
  const scene = new CadScene();
  const box = send(scene, { type: "inspect" }).scene.selection[0];
  const addCylinder = () => send(scene, { type: "create", unit: "mm", primitive: primitiveDefaults.cylinder }).createdId!;
  const drilled = send(scene, { type: "boolean", operation: "difference", a: box, b: addCylinder() });
  const side = addCylinder();
  send(scene, { type: "rotate", id: side, axis: "x", angle: 90, unit: "deg" });
  send(scene, { type: "translate", id: side, offset: [5, 0, 0], unit: "mm" });
  const cut = send(scene, { type: "boolean", operation: "difference", a: drilled.createdId!, b: side });
  const visible = cut.scene.objects.filter(model => model.visible);
  equal(visible.length, 1);
  const result = visible[0];
  check(result.volume > 0 && result.volume < drilled.scene.objects.find(model => model.id === drilled.createdId)!.volume,
    "Both holes leave a solid block.");
  check(result.preview.kind === "ready" && result.preview.indices.length >= (result.triangles - 1) * 3,
    "The viewport can draw the cut block despite a subprecision sliver.");
});

test("editor scaling keeps the base at its current height and supports undo", () => {
  const scene = new CadScene();
  const id = send(scene, { type: "inspect" }).scene.selection[0];
  const resized = send(scene, { type: "scale", id, factors: [1, 0.5, 1], anchor: "base" }).scene.objects[0];
  check(resized.preview.kind === "ready", "Scaled box preview");
  equal(resized.preview.bounds, { min: [-25, -15, -10], max: [25, 0, 10] });
  send(scene, { type: "translate", id, offset: [0, 10, 0], unit: "mm" });
  const enlarged = send(scene, { type: "scale", id, factors: [2, 2, 2], anchor: "base" }).scene.objects[0];
  check(enlarged.preview.kind === "ready", "Scaled moved box preview");
  equal(enlarged.preview.bounds, { min: [-50, -5, -20], max: [50, 25, 20] });
  const restored = send(scene, { type: "undo" }).scene.objects[0];
  check(restored.preview.kind === "ready", "Restored box preview");
  equal(restored.preview.bounds.min[1], -5);
  equal(restored.preview.bounds.max[1], 10);
});

test("rotation reset keeps later moves and base scaling, and can be undone and redone", () => {
  const scene = new CadScene();
  const id = send(scene, { type: "inspect" }).scene.selection[0];
  send(scene, { type: "rotate", id, axis: "x", angle: 35, unit: "deg" });
  send(scene, { type: "rotate", id, axis: "y", angle: -20, unit: "deg" });
  send(scene, { type: "translate", id, offset: [10, 5, -4], unit: "mm" });
  const tilted = send(scene, { type: "scale", id, factors: [2, 0.5, 1], anchor: "base" }).scene.objects[0];
  check(tilted.canResetRotation, "Reset available after multiple transforms");
  const restored = send(scene, { type: "resetRotation", id }).scene.objects[0];
  check(restored.preview.kind === "ready" && !restored.canResetRotation, "Reset clears rotation");
  equal(restored.preview.bounds, { min: [-40, -10, -14], max: [60, 5, 6] });
  equal(send(scene, { type: "undo" }).scene.objects[0].revision, tilted.revision);
  equal(send(scene, { type: "redo" }).scene.objects[0].revision, restored.revision);
});

test("geometry transforms are baked once, while rename and visibility retain geometry revision", () => {
  const scene = new CadScene(false);
  const id = addCube(scene);
  const initial = send(scene, { type: "inspect" }).scene.objects[0];
  const moved = send(scene, { type: "translate", id, offset: [4, 0, -2], unit: "mm" }).scene.objects[0];
  check(moved.preview.kind === "ready", "Moved preview");
  equal(moved.preview.origin, [4, 0, -2]);
  equal(moved.preview.bounds, { min: [3, -1, -3], max: [5, 1, -1] });
  const scaled = send(scene, { type: "scale", id, factors: [-2, 1, 1] }).scene.objects[0];
  equal(scaled.volume, 16);
  const rotated = send(scene, { type: "rotate", id, axis: "z", angle: 90, unit: "deg" }).scene.objects[0];
  check(rotated.preview.kind === "ready" && rotated.revision !== initial.revision, "Geometry revision advances.");
  const actual = [...rotated.preview.bounds.min, ...rotated.preview.bounds.max];
  check([3, -2, -3, 5, 2, -1].every((value, i) => Math.abs(value - actual[i]) < 1e-12), "Rotated bounds match within trigonometric rounding.");
  const renamed = send(scene, { type: "rename", id, name: " New name " }).scene.objects[0];
  equal([renamed.id, renamed.name, renamed.revision], [id, "New name", rotated.revision]);
  equal(send(scene, { type: "visibility", id, visible: false }).scene.objects[0].visible, false);
  equal(send(scene, { type: "delete", id }).scene.objects.length, 0);
  equal(send(scene, { type: "undo" }).scene.objects[0].id, id);
  equal(send(scene, { type: "redo" }).scene.objects.length, 0);
  check(addCube(scene) !== id, "IDs are never recycled by history.");
});

test("operand order is explicit and Boolean history restores visibility and selection", () => {
  const scene = new CadScene(false);
  const a = addCube(scene);
  const b = addCube(scene);
  send(scene, { type: "translate", id: b, offset: [1, 0, 0], unit: "mm" });
  send(scene, { type: "select", ids: [a, b] });
  const result = send(scene, { type: "boolean", operation: "difference", a, b });
  const left = result.scene.objects.at(-1)!;
  check(left.preview.kind === "ready", "Left remainder is displayed.");
  equal(left.preview.bounds.max[0], 0);
  equal(result.scene.objects.map(object => object.visible), [false, false, true]);
  equal(result.scene.selection, [left.id]);
  const undone = send(scene, { type: "undo" }).scene;
  equal(undone.selection, [a, b]);
  equal(undone.objects.map(object => object.visible), [true, true]);
  equal(send(scene, { type: "redo" }).scene.objects.at(-1)?.id, left.id);
  send(scene, { type: "undo" });
  send(scene, { type: "select", ids: [b, a] });
  const right = send(scene, { type: "boolean", operation: "difference", a: b, b: a }).scene.objects.at(-1)!;
  check(right.preview.kind === "ready", "Right remainder is displayed.");
  equal(right.preview.bounds.min[0], 1);
  equal(right.volume, 4);
});

test("the command layer runs the analytical demonstrations and creates editable empty results", () => {
  const scene = new CadScene();
  const cubes = send(scene, { type: "demo", demo: "cubes" });
  equal(cubes.scene.objects.filter(model => model.visible).map(model => model.volume), [12000, 4000, 4000]);
  const drill = send(scene, { type: "demo", demo: "drilled" });
  const two = send(scene, { type: "demo", demo: "two-holes" });
  const moved = send(scene, { type: "translate", id: two.createdId!, offset: [0, 2, 0], unit: "mm" });
  check(Math.abs(drill.scene.objects.at(-1)!.volume - 5228.141417748734) < 1e-8 &&
    Math.abs(moved.scene.objects.at(-1)!.volume - 6981.76623509137) < 1e-8, "Analytical bore volumes.");
  check(send(scene, { type: "demo", demo: "mixed" }).scene.objects.at(-1)!.volume < 8000, "Tilted cut removes volume.");
  const empty = send(scene, { type: "demo", demo: "empty" });
  equal(empty.scene.objects.at(-1)?.preview.kind, "empty");
  const visible = send(scene, { type: "delete", id: empty.createdId! });
  check(!visible.scene.objects.some(model => model.id === empty.createdId), "Empty result can be removed.");
});

test("failed geometry, non-finite parameters and resource exhaustion leave the scene and history untouched", () => {
  const scene = new CadScene(false);
  const setup = send(scene, { type: "demo", demo: "failure" }).scene;
  const [a, b] = setup.selection;
  const failed = scene.execute({ type: "boolean", operation: "union", a, b });
  check(!failed.ok && failed.code === "UNSUPPORTED_TOPOLOGY", "Touching edges must have a distinct editing error.");
  equal(send(scene, { type: "inspect" }).scene, setup);
  const nonfinite = scene.execute({ type: "translate", id: a, offset: [NaN, 0, 0], unit: "mm" });
  check(!nonfinite.ok && nonfinite.code === "INVALID_COMMAND", "Reject invalid vectors.");
  equal(send(scene, { type: "inspect" }).scene, setup);
  const primitive = { kind: "sphere", radius: 10, widthSegments: 32, heightSegments: 16 } as const;
  const first = send(scene, { type: "create", unit: "mm", primitive }).createdId!;
  const second = send(scene, { type: "create", unit: "mm", primitive }).createdId!;
  send(scene, { type: "rotate", id: second, axis: "y", angle: 23.71, unit: "deg" });
  send(scene, { type: "translate", id: second, offset: [3.643, 0.731, 2.622], unit: "mm" });
  const before = send(scene, { type: "inspect" }).scene;
  const budget = scene.execute({ type: "boolean", operation: "union", a: first, b: second });
  check(!budget.ok && budget.code === "RESOURCE_LIMIT", "Complex curved geometry still exhausts the interactive budget.");
  equal(send(scene, { type: "inspect" }).scene, before);
});

test("centered editor sphere and cylinder produce previews in either cut order", () => {
  const scene = new CadScene(false);
  const a = send(scene, { type: "create", unit: "mm", primitive: primitiveDefaults.sphere }).createdId!;
  const b = send(scene, { type: "create", unit: "mm", primitive: primitiveDefaults.cylinder }).createdId!;
  const operations = [
    { operation: "union", a, b },
    { operation: "intersection", a, b },
    { operation: "difference", a, b },
    { operation: "difference", a: b, b: a },
  ] as const;
  for (const command of operations) {
    const outcome = send(scene, { type: "boolean", ...command });
    const model = outcome.scene.objects.at(-1)!;
    check(model.preview.kind === "ready" && model.volume > 0, "Expected a nonempty indexed preview.");
    equal(model.preview.indices.length, model.triangles * 3);
    equal(outcome.scene.selection, [model.id]);
    equal(outcome.scene.objects.map(object => object.visible), [false, false, true]);
    equal(send(scene, { type: "undo" }).scene.objects.map(object => object.visible), [true, true]);
  }
});
