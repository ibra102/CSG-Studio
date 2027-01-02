import assert from "node:assert/strict";
import { test } from "node:test";
import { createAIScene, executeAIPlan } from "../../../src/ai/execute.ts";
import { AIPlanValidationError, validateAIPlan } from "../../../src/ai/plan.ts";
import type { AIPlanStep } from "../../../src/ai/plan.ts";

const cube = { type: "create", unit: "mm", primitive: { kind: "cube", size: 20 } } as const;
const create = { ...cube, as: "stock" };
const shift = { type: "translate", id: "$stock", offset: [1, 2, 3], unit: "mm" } as const;
const plan = (...steps: unknown[]) => ({ status: "ok", steps });

test("accepts valid JSON outcomes and the CAD command schemas", () => {
  const steps: AIPlanStep[] = [
    create, { ...cube, as: "other" }, shift,
    { type: "rotate", id: "$stock", angle: -360, axis: "x", unit: "deg" },
    { type: "scale", id: "$stock", factors: [-0.001, 1000, 1], anchor: "base" },
    { type: "boolean", a: "$stock", b: "$other", operation: "intersection", as: "shared" },
    { type: "select", ids: ["$stock", "$shared"] },
    { type: "resetRotation", id: "$stock" },
    { type: "rename", id: "$shared", name: "A name" },
    { type: "visibility", id: "$shared", visible: false },
    { type: "delete", id: "$stock" }, { type: "undo" }, { type: "redo" },
    { type: "inspect" }, { type: "demo", demo: "empty" },
  ];
  const input = JSON.parse(JSON.stringify(plan(...steps)));
  assert.deepEqual(validateAIPlan(input), input);
  const question = { status: "clarify", question: "What height should it have?" };
  const unsupported = { status: "unsupported", reason: "Fillets are unavailable." };
  assert.deepEqual(executeAIPlan(question), { ok: true, ...question });
  assert.deepEqual(executeAIPlan(unsupported), { ok: true, ...unsupported });
  assert.deepEqual(validateAIPlan(plan(cube)), plan(cube));
});

test("rejects unexpected fields and invalid primitive and transform values", () => {
  const invalid: [unknown, string][] = [
    [null, "$"],
    [{ status: "unknown" }, "$.status"],
    [{ status: "ok", steps: [] }, "$.steps"],
    [{ status: "clarify", question: "  " }, "$.question"],
    [{ status: "clarify", question: "Which one?", steps: [] }, "$.steps"],
    [{ status: "unsupported", reason: "Unavailable", details: "Extra" }, "$.details"],
    [plan({ type: "fillet" }), "$.steps[0].type"],
    [plan({ ...cube, unit: "cm" }), "$.steps[0].unit"],
    [plan({ ...cube, name: "a".repeat(81) }), "$.steps[0].name"],
    [plan({ ...cube, name: undefined }), "$.steps[0].name"],
    [plan({ ...cube, primitive: { kind: "torus" } }), "$.steps[0].primitive.kind"],
    [plan({ ...cube, primitive: { kind: "cube", size: 12, width: 12 } }), "$.steps[0].primitive.width"],
    [plan({ ...cube, primitive: { kind: "cube" } }), "$.steps[0].primitive.size"],
    [plan({ ...cube, primitive: { kind: "cube", size: 0 } }), "$.steps[0].primitive.size"],
    [plan({ ...cube, primitive: { kind: "cuboid", width: 4, height: 10_001, depth: 5 } }), "$.steps[0].primitive.height"],
    [plan({ ...cube, primitive: { kind: "cylinder", radius: 4, height: 6, segments: 8.5 } }), "$.steps[0].primitive.segments"],
    [plan({ ...cube, primitive: { kind: "cone", radius: 4, height: 6, segments: 65 } }), "$.steps[0].primitive.segments"],
    [plan({ ...cube, primitive: { kind: "pyramid", radius: 4, height: 6, sides: 2 } }), "$.steps[0].primitive.sides"],
    [plan({ ...cube, primitive: { kind: "sphere", radius: 4, widthSegments: 32, heightSegments: 17 } }), "$.steps[0].primitive.heightSegments"],
    [plan(create, { ...shift, as: "other" }), "$.steps[1].as"],
    [plan(create, { ...shift, offset: [1, 2] }), "$.steps[1].offset"],
    [plan(create, { ...shift, offset: [1, Infinity, 3] }), "$.steps[1].offset[1]"],
    [plan(create, { ...shift, offset: [1, 2, 1_000_001] }), "$.steps[1].offset[2]"],
    [plan(create, { type: "rotate", id: "$stock", angle: 361, axis: "z", unit: "deg" }), "$.steps[1].angle"],
    [plan(create, { type: "rotate", id: "$stock", angle: 10, axis: "Z", unit: "deg" }), "$.steps[1].axis"],
    [plan(create, { type: "rotate", id: "$stock", angle: 10, axis: "z", unit: "rad" }), "$.steps[1].unit"],
    [plan(create, { type: "scale", id: "$stock", factors: [0, 1, 1] }), "$.steps[1].factors[0]"],
    [plan(create, { type: "scale", id: "$stock", factors: [1, 1, 1], anchor: "top" }), "$.steps[1].anchor"],
    [plan(create, { type: "visibility", id: "$stock", visible: "false" }), "$.steps[1].visible"],
    [plan(create, { type: "select", ids: ["$stock", "$stock"] }), "$.steps[1].ids"],
    [plan({ type: "demo", demo: "custom" }), "$.steps[0].demo"],
  ];
  for (const [input, expectedPath] of invalid) {
    assert.throws(() => validateAIPlan(input), error => {
      assert.ok(error instanceof AIPlanValidationError);
      assert.equal(error.path, expectedPath);
      return true;
    });
  }
});

test("rejects duplicate aliases, forward and self references, and guessed engine IDs", () => {
  const invalid = [
    plan(create, create),
    plan({ ...create, as: "$stock" }),
    plan({ ...create, as: "stock " }),
    plan(shift, create),
    plan(create, { ...shift, id: "object-1" }),
    plan(create, { ...shift, id: "$Stock" }),
    plan(create, { type: "boolean", operation: "union", a: "$stock", b: "$same", as: "same" }),
    plan(create, { type: "boolean", operation: "union", a: "$stock", b: "$stock" }),
    plan(create, { type: "boolean", operation: "toString", a: "$stock", b: "$stock" }),
  ];
  for (const input of invalid) {
    assert.throws(() => validateAIPlan(input), AIPlanValidationError);
    const result = executeAIPlan(input);
    assert.ok(!result.ok && result.code === "INVALID_PLAN");
  }
});

test("executes an ordered series of creates, transforms and a Boolean with real result IDs", () => {
  const result = executeAIPlan(plan(
    create,
    { ...shift, offset: [4, 0, 0] },
    { type: "create", primitive: { kind: "cylinder", radius: 4, height: 30, segments: 8 }, unit: "mm", as: "drill" },
    { type: "boolean", operation: "difference", a: "$stock", b: "$drill", as: "cut" },
    { type: "translate", id: "$cut", offset: [0, 4, 0], unit: "mm" },
    { type: "select", ids: ["$cut"] },
  ));
  assert.ok(result.ok && result.status === "executed");
  assert.deepEqual(result.aliases, { stock: "object-1", drill: "object-3", cut: "object-4" });
  assert.deepEqual(result.scene.objects.map(object => object.visible), [false, false, true]);
  assert.deepEqual(result.scene.selection, [result.aliases.cut]);
  const final = result.scene.objects.at(-1)!;
  assert.ok(final.preview.kind === "ready");
  assert.deepEqual(final.preview.bounds, { min: [-6, -6, -10], max: [14, 14, 10] });
  assert.ok(Math.abs(final.volume - (8000 - 20 * 4 * 16 * Math.sin(Math.PI / 4))) < 1e-8);
});

test("replays existing scenes and uses their object IDs alongside aliases", () => {
  const snapshot = createAIScene([
    { ...cube, name: "Fixture" },
    { type: "translate", id: "object-1", unit: "mm", offset: [8, 0, 0] },
    { ...cube, name: "Blank" },
  ]);
  const result = executeAIPlan(plan(
    { type: "scale", id: "object-3", factors: [2, 1, 1] },
    { type: "boolean", operation: "difference", a: "object-3", b: "object-1", as: "cut" },
  ), snapshot);
  assert.ok(result.ok && result.status === "executed");
  assert.equal(result.aliases.cut, "object-5");
  assert.equal(result.scene.objects.at(-1)?.volume, 8000);
  assert.equal(snapshot.objects[1].volume, 8000);
  const spoofed = { ...snapshot, objects: snapshot.objects.slice(1) };
  assert.ok(!executeAIPlan(plan({ type: "inspect" }), spoofed).ok);
  assert.ok(!executeAIPlan(plan({ type: "delete", id: "object-2" }), snapshot).ok);
});

test("stops at the first engine error and permits a restored alias after undo", () => {
  const deletion = { type: "delete", id: "$stock" };
  const failed = executeAIPlan(plan(create, deletion, shift, { type: "undo" }));
  assert.ok(!failed.ok && failed.code === "STEP_FAILED");
  assert.equal(failed.stepIndex, 2);
  assert.equal(failed.cadCode, "INVALID_COMMAND");
  const restored = executeAIPlan(plan(create, deletion, { type: "undo" }, shift));
  assert.ok(restored.ok && restored.status === "executed");
  const contact = executeAIPlan(plan(
    create, { ...cube, as: "second" }, { ...shift, id: "$second", offset: [20, 20, 0] },
    { type: "boolean", a: "$stock", b: "$second", operation: "union", as: "fail" },
  ));
  assert.ok(!contact.ok && contact.code === "STEP_FAILED");
  assert.equal(contact.cadCode, "UNSUPPORTED_TOPOLOGY");
  assert.equal(contact.stepIndex, 3);
});
