import { createCadService } from "./service.ts";
import type { CadReply, CadRequest } from "./types.ts";

// This entry point is bundled as a dedicated module worker by Vite.
const worker = globalThis as unknown as {
  onmessage: ((event: MessageEvent<CadRequest>) => void) | null;
  postMessage(reply: CadReply): void;
};
const run = createCadService();
worker.onmessage = event => worker.postMessage(run(event.data));
