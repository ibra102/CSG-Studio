import { CadScene } from "./scene.ts";
import { failure } from "./messages.ts";
import type { CadReply, CadRequest } from "./types.ts";

export function createCadService(withInitialBox = true): (request: CadRequest) => CadReply {
  let scene = new CadScene(withInitialBox);
  return request => {
    if (request.replay) {
      const restored = new CadScene(withInitialBox);
      for (const command of request.replay) {
        const result = restored.executeJournalEntry(command);
        if (!result.ok) return {
          id: request.id, fatal: true,
          outcome: failure("WORKER_FAILED", "The confirmed command journal could not be replayed."),
        };
      }
      scene = restored;
    }
    const outcome = scene.executeJournalEntry(request.command);
    return { id: request.id, outcome, fatal: !outcome.ok && outcome.code === "WORKER_FAILED" };
  };
}
