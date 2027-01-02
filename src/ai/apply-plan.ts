import type { CadCommand, CadOutcome, ObjectId, SceneSnapshot } from "../cad/types.ts";
import type { AIPlanExecution } from "./execute.ts";
import type { AIPlan, AIPlanStep } from "./plan.ts";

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

export function executePlanSteps(
  plan: Extract<AIPlan, { status: "ok" }>, initialScene: SceneSnapshot, execute: (command: CadCommand) => CadOutcome,
): Extract<AIPlanExecution, { status: "executed" } | { code: "STEP_FAILED" }> {
  let scene = initialScene;
  const aliases = new Map<string, ObjectId>();
  for (const [stepIndex, step] of plan.steps.entries()) {
    function resolve(reference: string): ObjectId {
      if (!reference.startsWith("$")) return reference;
      const id = aliases.get(reference.slice(1));
      if (id === undefined) throw new Error(`Validated alias ${reference} has no engine result.`);
      return id;
    }
    // The scene checks that the resolved IDs are still current after delete, undo, or redo.
    const outcome = execute(resolveStep(step, resolve));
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
