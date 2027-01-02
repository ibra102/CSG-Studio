import { createCadService } from "../cad/service.ts";
import type { Bounds, CadErrorCode, CadJournalEntry, ObjectId, SceneSnapshot } from "../cad/types.ts";
import { AIPlanValidationError, validateAIPlan } from "./plan.ts";
import type { AIPlan } from "./plan.ts";
import { executePlanSteps } from "./apply-plan.ts";
import { summarizeAIObject, summarizeAIScene } from "./scene-context.ts";
import type { AIScene } from "./scene-context.ts";

export type { AIScene } from "./scene-context.ts";

export type AIPlanExecution =
  | { ok: true; status: "executed"; scene: SceneSnapshot; aliases: Readonly<Record<string, ObjectId>> }
  | ({ ok: true } & Exclude<AIPlan, { status: "ok" }>)
  | { ok: false; code: "INVALID_PLAN" | "INVALID_SCENE"; message: string }
  | { ok: false; code: "STEP_FAILED"; stepIndex: number; cadCode: CadErrorCode; message: string };

const emptyAIScene: AIScene = { objects: [], selection: [], replay: [] };

function sameBounds(a: Bounds | null, b: Bounds | null): boolean {
  if (a === null || b === null) return a === b;
  return a.min.every((value, axis) => value === b.min[axis]) && a.max.every((value, axis) => value === b.max[axis]);
}

function matchesScene(actual: SceneSnapshot, supplied: AIScene): boolean {
  if (actual.objects.length !== supplied.objects.length || actual.selection.length !== supplied.selection.length) return false;
  const expected = new Map(supplied.objects.map(object => [object.id, object]));
  return actual.selection.every((id, index) => id === supplied.selection[index]) && actual.objects.every(model => {
    const object = summarizeAIObject(model);
    const match = expected.get(object.id);
    return match && object.name === match.name && object.kind === match.kind && object.visible === match.visible &&
      object.volume === match.volume && object.canResetRotation === match.canResetRotation && sameBounds(object.bounds, match.bounds);
  });
}

/** Build the JSON scene context from confirmed commands starting at an empty CAD scene. */
export function createAIScene(replay: readonly CadJournalEntry[] = []): AIScene {
  const journal = structuredClone(replay);
  const { outcome } = createCadService(false)({ id: 0, command: { type: "inspect" }, replay: journal });
  if (!outcome.ok) throw new Error(outcome.message);
  return summarizeAIScene(outcome.scene, journal);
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

  return executePlanSteps(plan, restored.scene, command => service({ id: 0, command }).outcome);
}
