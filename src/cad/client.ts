import { failure } from "./messages.ts";
import { emptyScene } from "./types.ts";
import type { CadCommand, CadOutcome, CadReply, CadRequest, SceneSnapshot } from "./types.ts";

export type CadTransport = {
  listen(reply: (message: CadReply) => void, error: () => void): void;
  send(request: CadRequest): void;
  terminate(): void;
};

export function browserTransport(): CadTransport {
  const worker = new Worker(new URL("./cad.worker.ts", import.meta.url), { type: "module" });
  return {
    listen(reply, error) {
      worker.onmessage = (event: MessageEvent<CadReply>) => reply(event.data);
      worker.onerror = event => { event.preventDefault(); error(); };
      worker.onmessageerror = error;
    },
    send: request => worker.postMessage(request),
    terminate: () => worker.terminate(),
  };
}

export type CadView = {
  scene: SceneSnapshot;
  busy: boolean;
  notice: CadOutcome | null;
};

type Pending = { id: number; command: CadCommand; settle: (outcome: CadOutcome) => void };

export class CadClient {
  private readonly createTransport: () => CadTransport;
  private readonly journal: CadCommand[] = [];
  private readonly listeners = new Set<() => void>();
  private transport: CadTransport | undefined;
  private pending: Pending | undefined;
  private requestId = 0;
  private view: CadView = { scene: emptyScene, busy: false, notice: null };

  constructor(createTransport: () => CadTransport = browserTransport) {
    this.createTransport = createTransport;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getView = (): CadView => this.view;

  exportDesign() {
    return { version: 1, commands: structuredClone(this.journal) };
  }

  private publish(view: CadView): void {
    this.view = view;
    this.listeners.forEach(listener => listener());
  }

  private stop(): void {
    const transport = this.transport;
    this.transport = undefined;
    transport?.terminate();
  }

  private finish(outcome: CadOutcome, fatal = false): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = undefined;
    if (fatal) this.stop();
    if (outcome.ok && pending.command.type !== "inspect") this.journal.push(pending.command);
    this.publish({ scene: outcome.ok ? outcome.scene : this.view.scene, busy: false, notice: outcome });
    pending.settle(outcome);
  }

  dispatch(command: CadCommand): Promise<CadOutcome> {
    // A newer command supersedes work that has not been acknowledged by this client.
    if (this.pending) this.cancel();
    return new Promise(resolve => {
      try {
        const replay = this.transport ? undefined : [...this.journal];
        const transport = this.transport ?? this.createTransport();
        this.transport = transport;
        const request: CadRequest = { id: ++this.requestId, command: structuredClone(command), replay };
        this.pending = { id: request.id, command: request.command, settle: resolve };
        transport.listen(reply => {
          if (this.transport === transport && this.pending?.id === reply.id) this.finish(reply.outcome, reply.fatal);
        }, () => {
          if (this.transport !== transport) return;
          if (this.pending) this.finish(failure("WORKER_FAILED"), true);
          else this.stop();
        });
        this.publish({ ...this.view, busy: true, notice: null });
        transport.send(request);
      } catch {
        const outcome = failure("WORKER_FAILED");
        if (this.pending) this.finish(outcome, true);
        else {
          this.stop();
          this.publish({ ...this.view, busy: false, notice: outcome });
          resolve(outcome);
        }
      }
    });
  }

  cancel(): void {
    if (this.pending) this.finish(failure("CANCELLED"), true);
  }

  close(): void {
    this.cancel();
    this.stop();
  }
}
