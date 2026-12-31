import { createCadService } from "../cad/service.ts";
import type { Bounds, CadCommand, CadErrorCode, ObjectId, SceneObject, SceneSnapshot } from "../cad/types.ts";
import { AIPlanValidationError, validateAIPlan } from "./plan.ts";
import type { AIPlan, AIPlanStep } from "./plan.ts";

type AIObject = Pick<SceneObject, "id" | "name" | "kind" | "visible" | "volume" | "canResetRotation"> & {
  readonly bounds: Bounds | null;
};

export type AIScene = {
  readonly objects: readonly AIObject[];
  readonly selection: readonly ObjectId[];
  readonly replay: readonly CadCommand[];
};

export type AIPlanExecution =
  | { ok: true; status: "executed"; scene: SceneSnapshot; aliases: Readonly<Record<string, ObjectId>> }
  | ({ ok: true } & Exclude<AIPlan, { status: "ok" }>)
  | { ok: false; code: "INVALID_PLAN" | "INVALID_SCENE"; message: string }
  | { ok: false; code: "STEP_FAILED"; stepIndex: number; cadCode: CadErrorCode; message: string };

const emptyAIScene: AIScene = { objects: [], selection: [], replay: [] };

function summarize({ id, name, kind, visible, volume, canResetRotation, preview }: SceneObject): AIObject {
  return { id, name, kind, visible, volume, canResetRotation, bounds: preview.kind === "ready" ? preview.bounds : null };
}

function sameBounds(a: Bounds | null, b: Bounds | null): boolean {
  if (a === null || b === null) return a === b;
  return a.min.every((value, axis) => value === b.min[axis]) && a.max.every((value, axis) => value === b.max[axis]);
}

function matchesScene(actual: SceneSnapshot, supplied: AIScene): boolean {
  if (actual.objects.length !== supplied.objects.length || actual.selection.length !== supplied.selection.length) return false;
  const expected = new Map(supplied.objects.map(object => [object.id, object]));
  return actual.selection.every((id, index) => id === supplied.selection[index]) && actual.objects.every(model => {
    const object = summarize(model);
    const match = expected.get(object.id);
    return match && object.name === match.name && object.kind === match.kind && object.visible === match.visible &&
      object.volume === match.volume && object.canResetRotation === match.canResetRotation && sameBounds(object.bounds, match.bounds);
  });
}

/** Build the JSON scene context from confirmed commands starting at an empty CAD scene. */
export function createAIScene(replay: readonly CadCommand[] = []): AIScene {
  const journal = structuredClone(replay);
  const { outcome } = createCadService(false)({ id: 0, command: { type: "inspect" }, replay: journal });
  if (!outcome.ok) throw new Error(outcome.message);
  return { objects: outcome.scene.objects.map(summarize), selection: outcome.scene.selection, replay: journal };
}

function resolveStep(step: AIPlanStep, resolve: (reference: string) => ObjectId): CadCommand {
  switch (step.type) {
    case "create": {
      const { as: _alias, ...command } = step;
      return command;
    }
    case "boolean": {
      const { as: _alias, ...command } = step;
      return { ...command, a: resolve(command.a), b: resolve(command.b) };
    }
    case "select":
      return { ...step, ids: step.ids.map(resolve) };
    default:
      return "id" in step ? { ...step, id: resolve(step.id) } : step;
  }
}

export function executeAIPlan(input: unknown, context: AIScene = emptyAIScene): AIPlanExecution {
  let plan: AIPlan;
  try {
    plan = validateAIPlan(input, context);
  } catch (error) {
    if (!(error instanceof AIPlanValidationError)) throw error;
    return { ok: false, code: "INVALID_PLAN", message: error.message };
  }
  if (plan.status !== "ok") return { ok: true, ...plan };

  const service = createCadService(false);
  const restored = service({ id: 0, command: { type: "inspect" }, replay: context.replay }).outcome;
  if (!restored.ok) return { ok: false, code: "INVALID_SCENE", message: restored.message };
  if (!matchesScene(restored.scene, context)) {
    return { ok: false, code: "INVALID_SCENE", message: "The supplied objects or selection do not match the replayed scene." };
  }

  let scene = restored.scene;
  const aliases = new Map<string, ObjectId>();
  for (const [stepIndex, step] of plan.steps.entries()) {
    function resolve(reference: string): ObjectId {
      if (!reference.startsWith("$")) return reference;
      const id = aliases.get(reference.slice(1));
      if (id === undefined) throw new Error(`Validated alias ${reference} has no engine result.`);
      return id;
    }
    // The scene checks that the resolved IDs are still current after delete, undo, or redo.
    const outcome = service({ id: stepIndex + 1, command: resolveStep(step, resolve) }).outcome;
    if (!outcome.ok) return { ok: false, code: "STEP_FAILED", stepIndex, cadCode: outcome.code, message: outcome.message };
    if ("as" in step && step.as !== undefined) {
      if (outcome.createdId === undefined) {
        return { ok: false, code: "STEP_FAILED", stepIndex, cadCode: "WORKER_FAILED", message: "The engine returned no created object ID." };
      }
      aliases.set(step.as, outcome.createdId);
    }
    scene = outcome.scene;
  }
  return { ok: true, status: "executed", scene, aliases: Object.fromEntries(aliases) };
}
