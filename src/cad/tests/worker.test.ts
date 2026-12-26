import { CadClient } from "../client.ts";
import type { CadTransport } from "../client.ts";
import { createCadService } from "../service.ts";
import type { CadCommand, CadOutcome, CadReply, CadRequest } from "../types.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function ok(outcome: CadOutcome): Extract<CadOutcome, { ok: true }> {
  check(outcome.ok, outcome.ok ? "" : outcome.message);
  return outcome;
}

class DeferredTransport implements CadTransport {
  readonly run = createCadService(false);
  request?: CadRequest;
  terminated = false;
  receive: (reply: CadReply) => void = () => {};
  fail: () => void = () => {};

  listen(receive: (reply: CadReply) => void, fail: () => void): void {
    this.receive = receive;
    this.fail = fail;
  }

  send(request: CadRequest): void {
    this.request = structuredClone(request);
  }

  compute(): CadReply {
    const request = this.request;
    check(request, "Expected a work request.");
    this.request = undefined;
    return structuredClone(this.run(request));
  }

  terminate(): void { this.terminated = true; }
}

function harness() {
  const workers: DeferredTransport[] = [];
  const client = new CadClient(() => {
    const transport = new DeferredTransport();
    workers.push(transport);
    return transport;
  });
  const current = () => workers.at(-1)!;
  const execute = async (command: CadCommand) => {
    const result = client.dispatch(command);
    current().receive(current().compute());
    return ok(await result);
  };
  return { client, current, execute };
}

async function test(name: string, run: () => Promise<void>): Promise<void> {
  await run();
  console.log(`PASS ${name}`);
}

const create: CadCommand = { type: "create", primitive: { kind: "cube", size: 2 }, unit: "mm" };

await test("cancellation drops already computed but unacknowledged geometry and replays confirmed commands", async () => {
  const { client, current, execute } = harness();
  const a = (await execute(create)).createdId!;
  const b = (await execute(create)).createdId!;
  await execute({ type: "translate", id: b, offset: [1, 0, 0], unit: "mm" });
  const before = client.getView().scene;
  const work = client.dispatch({ type: "boolean", operation: "union", a, b });
  check(client.getView().busy, "Waiting is visible while a Boolean is pending.");
  const oldWorker = current();
  const obsolete = oldWorker.compute();
  check(obsolete.outcome.ok && obsolete.outcome.scene.objects.length === 3, "The cancelled worker had already computed a result.");
  client.cancel();
  const cancelled = await work;
  check(!cancelled.ok && cancelled.code === "CANCELLED" && oldWorker.terminated, "Cancellation must terminate the old worker.");
  oldWorker.receive(obsolete);
  check(client.getView().scene === before, "Stale reply must not change the scene.");
  const restored = await execute({ type: "boolean", operation: "difference", a, b });
  check(current() !== oldWorker && restored.scene.objects.length === 3, "Replay must recover exactly the acknowledged operands.");
  check(restored.scene.objects.at(-1)?.volume === 4, "Restored authoritative meshes support another Boolean.");
  client.close();
});

await test("undo or delete supersedes a pending edit and stale replies cannot revive objects", async () => {
  const { client, current, execute } = harness();
  const id = (await execute(create)).createdId!;
  const unconfirmed = client.dispatch({ type: "translate", id, offset: [3, 0, 0], unit: "mm" });
  const old = current();
  const stale = old.compute();
  const undone = await execute({ type: "undo" });
  const result = await unconfirmed;
  check(!result.ok && result.code === "CANCELLED" && undone.scene.objects.length === 0, "Undo must supersede the translation.");
  old.receive(stale);
  check(client.getView().scene.objects.length === 0, "Old translation cannot restore a deleted model.");
  await execute({ type: "redo" });
  const unresolved = client.dispatch({ type: "scale", id, factors: [2, 2, 2] });
  const previousWorker = current();
  const staleScale = previousWorker.compute();
  await execute({ type: "delete", id });
  previousWorker.receive(staleScale);
  const scaled = await unresolved;
  check(!scaled.ok && client.getView().scene.objects.length === 0, "Delete must win over a late transform.");
  client.close();
});

await test("worker failure preserves a completed two-hole command and its undo/redo history", async () => {
  const { client, current, execute } = harness();
  const model = await execute({ type: "demo", demo: "two-holes" });
  const id = model.createdId!;
  check(Math.abs(model.scene.objects.at(-1)!.volume - 6981.76623509137) < 1e-8, "Consecutive cuts run in the worker service.");
  const interrupted = client.dispatch({ type: "rename", id, name: "Unconfirmed" });
  current().fail();
  const failed = await interrupted;
  check(!failed.ok && failed.code === "WORKER_FAILED" && client.getView().scene === model.scene, "Failure preserves visible models.");
  const undo = await execute({ type: "undo" });
  check(undo.scene.objects.length === 0, "The whole demonstration is one history entry.");
  const redo = await execute({ type: "redo" });
  check(redo.scene.objects.at(-1)?.id === id && redo.scene.objects.at(-1)?.triangles === 84,
    "Redo after reconnection restores the deterministic Boolean result.");
  client.close();
});
