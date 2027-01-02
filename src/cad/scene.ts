import {
  CsgBooleanError, cone, cube, cuboid, cylinder, difference, getBoundingBox, intersection, meshSignedVolume,
  pyramid, rotateMesh, scaleMesh, sphere, translateMesh, union, validateMesh,
} from "../engine/geometry.ts";
import type { TriangleMesh } from "../engine/geometry.ts";
import { MAX_POSITION_MM, MAX_RADIAL_SEGMENTS, MAX_SIZE_MM, MAX_SPHERE_HEIGHT, MAX_SPHERE_WIDTH, MIN_SIZE_MM, initialBoxCommand, interactiveBudget } from "./settings.ts";
import { demos, runDemo } from "./demos.ts";
import { buildRenderMesh } from "./render-mesh.ts";
import type { CadCommand, CadJournalEntry, CadOutcome, ObjectId, Primitive, SceneObject, SceneSnapshot, Triple } from "./types.ts";
import { failure } from "./messages.ts";
import { executePlanSteps } from "../ai/apply-plan.ts";
import { AIPlanValidationError, validateAIPlan } from "../ai/plan.ts";

type Model = Omit<SceneObject, "preview" | "triangles" | "volume" | "canResetRotation"> & {
  mesh: TriangleMesh;
  // Keep a version with the same moves and resizes, but without the rotations.
  unrotated?: TriangleMesh;
};
type ModelState = { objects: readonly Model[]; selection: readonly ObjectId[] };
type Draft = { state: ModelState; serial: number };
type EditingCommand = Exclude<CadCommand, { type: "demo" | "undo" | "redo" | "inspect" }>;
const historyLimit = 32;

const operations = { union, intersection, difference };
function reject(message: string): never {
  throw new RangeError(message);
}

function numberIn(value: number, min: number, max: number, label: string): number {
  if (!Number.isFinite(value) || value < min || value > max) reject(`${label} must be between ${min} and ${max}.`);
  return value;
}

function size(value: number, label: string): number {
  return numberIn(value, MIN_SIZE_MM, MAX_SIZE_MM, `${label} in millimeters`);
}

function count(value: number, min: number, max: number): number {
  if (!Number.isInteger(value)) reject("Segment counts must be whole numbers.");
  return numberIn(value, min, max, "Segment count");
}

function vector(values: Triple, limit: number, label: string): [number, number, number] {
  if (!Array.isArray(values) || values.length !== 3) reject(`${label} requires three numbers.`);
  return [0, 1, 2].map(axis => numberIn(values[axis], -limit, limit, label)) as [number, number, number];
}

function createPrimitive(spec: Primitive): TriangleMesh {
  if (!spec || typeof spec !== "object") reject("Choose a supported primitive.");
  switch (spec.kind) {
    case "cube": return cube(size(spec.size, "Side length"));
    case "cuboid": return cuboid(size(spec.width, "Width"), size(spec.height, "Height"), size(spec.depth, "Depth"));
    case "cylinder":
    case "cone": {
      const create = spec.kind === "cylinder" ? cylinder : cone;
      return create(size(spec.radius, "Radius"), size(spec.height, "Height"), count(spec.segments, 3, MAX_RADIAL_SEGMENTS));
    }
    case "sphere": return sphere(size(spec.radius, "Radius"),
      count(spec.widthSegments, 3, MAX_SPHERE_WIDTH), count(spec.heightSegments, 2, MAX_SPHERE_HEIGHT));
    case "pyramid": return pyramid(count(spec.sides, 3, MAX_RADIAL_SEGMENTS),
      size(spec.radius, "Radius"), size(spec.height, "Height"));
    default: return reject("Choose a supported primitive.");
  }
}

function nameOf(value: string): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 80) reject("Enter a name of 1 to 80 characters.");
  return value.trim();
}

function checkMesh(mesh: TriangleMesh): void {
  const issues = validateMesh(mesh);
  if (issues.length) throw new CsgBooleanError("INVALID_OPERAND", issues[0].message);
  const bounds = getBoundingBox(mesh);
  if (bounds && [...bounds.min, ...bounds.max].some(value => Math.abs(value) > MAX_POSITION_MM)) {
    reject(`Geometry must stay within ±${MAX_POSITION_MM} mm.`);
  }
}

function pivotOf(mesh: TriangleMesh, anchor: "center" | "base" = "center"): [number, number, number] {
  const bounds = getBoundingBox(mesh);
  if (!bounds) return [0, 0, 0];
  const { min, max } = bounds;
  const y = anchor === "base" ? min[1] : (min[1] + max[1]) / 2;
  return [(min[0] + max[0]) / 2, y, (min[2] + max[2]) / 2];
}

function selectedObject(state: ModelState, id: ObjectId): Model {
  const object = state.objects.find(candidate => candidate.id === id);
  if (!object) reject("That model no longer exists.");
  return object;
}

function replace(draft: Draft, id: ObjectId, update: Partial<Model>): void {
  draft.state = { ...draft.state, objects: draft.state.objects.map(model => model.id === id ? { ...model, ...update } : model) };
}

function addModel(draft: Draft, kind: Model["kind"], mesh: TriangleMesh, name?: string): ObjectId {
  checkMesh(mesh);
  const revision = ++draft.serial;
  const id = `object-${revision}`;
  const displayName = kind[0].toUpperCase() + kind.slice(1);
  const model: Model = { id, revision, kind, mesh, name: name === undefined ? `${displayName} ${revision}` : nameOf(name), visible: true };
  draft.state = { objects: [...draft.state.objects, model], selection: [id] };
  return id;
}

function applyEdit(draft: Draft, command: EditingCommand): ObjectId | undefined {
  switch (command.type) {
    case "select": {
      if (!Array.isArray(command.ids) || command.ids.length > 2 || new Set(command.ids).size !== command.ids.length) {
        reject("Select up to two distinct models.");
      }
      command.ids.forEach(id => selectedObject(draft.state, id));
      draft.state = { ...draft.state, selection: [...command.ids] };
      return;
    }
    case "create":
      if (command.unit !== "mm") reject("Primitive dimensions must use millimeters.");
      return addModel(draft, command.primitive?.kind, createPrimitive(command.primitive), command.name);
    case "boolean": {
      const a = selectedObject(draft.state, command.a);
      const b = selectedObject(draft.state, command.b);
      if (a.id === b.id) reject("Choose two distinct operands.");
      if (!Object.hasOwn(operations, command.operation)) reject("Choose a Boolean operation.");
      const result = operations[command.operation](a.mesh, b.mesh, interactiveBudget);
      const id = addModel(draft, command.operation, result, command.name);
      replace(draft, a.id, { visible: false });
      replace(draft, b.id, { visible: false });
      return id;
    }
    case "rename":
      replace(draft, selectedObject(draft.state, command.id).id, { name: nameOf(command.name) });
      return;
    case "visibility":
      if (typeof command.visible !== "boolean") reject("Visibility must be true or false.");
      replace(draft, selectedObject(draft.state, command.id).id, { visible: command.visible });
      return;
    case "delete": {
      const { id } = selectedObject(draft.state, command.id);
      draft.state = {
        objects: draft.state.objects.filter(model => model.id !== id),
        selection: draft.state.selection.filter(selected => selected !== id),
      };
      return;
    }
    case "resetRotation": {
      const { id, unrotated } = selectedObject(draft.state, command.id);
      if (!unrotated) reject("This model has no rotation to reset.");
      replace(draft, id, { mesh: unrotated, unrotated: undefined, revision: ++draft.serial });
      return;
    }
    case "translate":
    case "rotate":
    case "scale": {
      const model = selectedObject(draft.state, command.id);
      const { id, mesh } = model;
      let unrotated = model.unrotated;
      if (mesh.triangles.length === 0) reject("An empty result has no geometry to transform.");
      let transformed: TriangleMesh;
      if (command.type === "translate") {
        if (command.unit !== "mm") reject("Translation must use millimeters.");
        const offset = vector(command.offset, MAX_POSITION_MM, "Offset");
        transformed = translateMesh(mesh, offset);
        if (unrotated) unrotated = translateMesh(unrotated, offset);
      } else if (command.type === "rotate") {
        if (command.unit !== "deg") reject("Rotation must use degrees.");
        const angle = numberIn(command.angle, -360, 360, "Angle");
        transformed = rotateMesh(mesh, command.axis, angle * Math.PI / 180, pivotOf(mesh));
        unrotated ??= mesh;
      } else {
        const factors = vector(command.factors, 1000, "Scale factor");
        if (factors.some(factor => Math.abs(factor) < 0.001)) reject("Each scale factor needs a magnitude of at least 0.001.");
        transformed = scaleMesh(mesh, factors, pivotOf(mesh, command.anchor));
        if (unrotated) unrotated = scaleMesh(unrotated, factors, pivotOf(unrotated, command.anchor));
      }
      checkMesh(transformed);
      replace(draft, id, { mesh: transformed, unrotated, revision: ++draft.serial });
      return;
    }
    default: return reject("Unknown editing command.");
  }
}

export class CadScene {
  private state: ModelState = { objects: [], selection: [] };
  private serial = 0;
  private revision = 0;
  private past: ModelState[] = [];
  private future: ModelState[] = [];
  private presentation = new WeakMap<TriangleMesh, Pick<SceneObject, "preview" | "volume" | "triangles">>();

  constructor(withInitialBox = true) {
    if (withInitialBox) {
      const draft = { state: this.state, serial: this.serial };
      applyEdit(draft, initialBoxCommand);
      this.state = draft.state;
      this.serial = draft.serial;
    }
  }

  private snapshot(state: ModelState, revision: number, canUndo: boolean, canRedo: boolean): SceneSnapshot {
    const objects = state.objects.map(({ mesh, unrotated, ...metadata }): SceneObject => {
      let display = this.presentation.get(mesh);
      if (!display) {
        display = { preview: buildRenderMesh(mesh), triangles: mesh.triangles.length, volume: meshSignedVolume(mesh) };
        this.presentation.set(mesh, display);
      }
      return { ...metadata, ...display, canResetRotation: !!unrotated };
    });
    return { objects, selection: [...state.selection], revision, canUndo, canRedo };
  }

  executeJournalEntry(entry: CadJournalEntry): CadOutcome {
    return entry?.type === "applyAIPlan" ? this.executeAIPlan(entry.plan) : this.execute(entry);
  }

  private executeAIPlan(input: unknown): CadOutcome {
    let plan;
    try {
      plan = validateAIPlan(input, this.state);
    } catch (error) {
      if (!(error instanceof AIPlanValidationError)) throw error;
      return failure("INVALID_COMMAND", "The plan is invalid for this scene.");
    }
    if (plan.status !== "ok") return failure("INVALID_COMMAND", "The plan has no CAD commands.");

    const staged = new CadScene(false);
    staged.state = this.state;
    staged.serial = this.serial;
    staged.revision = this.revision;
    staged.past = [...this.past];
    staged.future = [...this.future];
    // Meshes and their display snapshots are immutable. Only the staging scene's state and history change.
    staged.presentation = this.presentation;
    const result = executePlanSteps(plan, staged.snapshot(staged.state, staged.revision, !!staged.past.length, !!staged.future.length),
      command => staged.execute(command));
    if (!result.ok) {
      return { ok: false, code: result.cadCode, message: `Plan step ${result.stepIndex + 1} failed. ${result.message}` };
    }

    const first = plan.steps[0].type;
    const nativeHistory = plan.steps.length === 1 && (first === "undo" || first === "redo");
    const hasEdit = plan.steps.some(step => step.type !== "select" && step.type !== "inspect");
    if (nativeHistory) {
      this.past = staged.past;
      this.future = staged.future;
    } else if (hasEdit) {
      this.recordEdit();
    }
    this.state = staged.state;
    this.serial = staged.serial;
    this.revision += 1;
    return {
      ok: true, message: "Design plan applied.",
      scene: { ...result.scene, revision: this.revision, canUndo: !!this.past.length, canRedo: !!this.future.length },
    };
  }

  private recordEdit(): void {
    this.past.push(this.state);
    if (this.past.length > historyLimit) this.past.shift();
    this.future.length = 0;
  }

  execute(command: CadCommand): CadOutcome {
    try {
      if (!command || typeof command !== "object") reject("Expected a CAD command.");
      if (command.type === "inspect") {
        return { ok: true, scene: this.snapshot(this.state, this.revision, !!this.past.length, !!this.future.length), message: "" };
      }
      if (command.type === "undo" || command.type === "redo") {
        const from = command.type === "undo" ? this.past : this.future;
        const into = command.type === "undo" ? this.future : this.past;
        const state = from.at(-1);
        if (!state) return failure("INVALID_COMMAND", `There is nothing to ${command.type}.`);
        const scene = this.snapshot(state, this.revision + 1,
          command.type === "undo" ? from.length > 1 : true, command.type === "redo" ? from.length > 1 : true);
        from.pop();
        into.push(this.state);
        this.state = state;
        this.revision += 1;
        return { ok: true, scene, message: command.type === "undo" ? "Edit undone." : "Edit restored." };
      }

      const draft = { state: this.state, serial: this.serial };
      let createdId: ObjectId | undefined;
      if (command.type === "demo") {
        if (!demos.some(demo => demo.id === command.demo)) reject("Unknown demonstration.");
        for (const model of draft.state.objects) if (model.visible) applyEdit(draft, { type: "visibility", id: model.id, visible: false });
        createdId = runDemo(command.demo, edit => applyEdit(draft, edit));
      } else {
        createdId = applyEdit(draft, command);
      }
      const history = command.type !== "select";
      // Finish producing the display snapshot before changing authoritative state or undo history.
      const scene = this.snapshot(draft.state, this.revision + 1, history || !!this.past.length, !history && !!this.future.length);
      if (history) this.recordEdit();
      this.state = draft.state;
      this.serial = draft.serial;
      this.revision += 1;
      const created = scene.objects.find(model => model.id === createdId);
      let message = created ? `${created.name} created.` : history ? "Scene updated." : "";
      if (command.type === "resetRotation") {
        message = `Rotation reset for ${selectedObject(this.state, command.id).name}.`;
      } else if (command.type === "rotate") {
        const model = selectedObject(this.state, command.id);
        message = `${model.name} rotated by ${command.angle} degrees around the ${command.axis.toUpperCase()} axis.`;
      }
      if (created?.triangles === 0) message = `${created.name} has no solid volume. The empty result is in Models.`;
      return { ok: true, scene, message, createdId };
    } catch (error) {
      if (error instanceof CsgBooleanError) return failure(error.code, error.message);
      if (error instanceof RangeError) return failure("INVALID_COMMAND", error.message);
      return failure("WORKER_FAILED", "The operation could not be completed.");
    }
  }
}
