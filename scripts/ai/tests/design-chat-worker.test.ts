/// <reference lib="dom" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAIScene } from '../../../src/ai/execute.ts'
import { validateAIPlan } from '../../../src/ai/plan.ts'
import type { AIPlan } from '../../../src/ai/plan.ts'
import { CadClient } from '../../../src/cad/client.ts'
import type { CadTransport } from '../../../src/cad/client.ts'
import { createCadService } from '../../../src/cad/service.ts'
import type { CadReply, CadRequest } from '../../../src/cad/types.ts'

class WorkerDouble implements CadTransport {
  readonly run = createCadService()
  receive: (reply: CadReply) => void = () => {}
  crash: () => void = () => {}
  pending?: CadRequest
  terminated = false

  listen(receive: (reply: CadReply) => void, crash: () => void) {
    this.receive = receive
    this.crash = crash
  }

  send(request: CadRequest) {
    this.pending = structuredClone(request)
  }

  finish() {
    const request = this.pending
    assert.ok(request)
    this.pending = undefined
    this.receive(structuredClone(this.run(request)))
  }

  terminate() { this.terminated = true }
}

async function boot() {
  const transports: WorkerDouble[] = []
  const client = new CadClient(() => {
    const worker = new WorkerDouble()
    transports.push(worker)
    return worker
  })
  const worker = () => transports.at(-1)!
  const initial = client.dispatch({ type: 'inspect' })
  worker().finish()
  assert.ok((await initial).ok)
  return { client, worker }
}

type Executable = Extract<AIPlan, { status: 'ok' }>

const create: Executable['steps'][number] = { type: 'create', primitive: { kind: 'cube', size: 10 }, unit: 'mm', as: 'tool' }
const multi: Executable = {
  status: 'ok',
  steps: [
    create,
    { type: 'rotate', id: '$tool', axis: 'y', angle: 90, unit: 'deg' },
    { type: 'translate', id: '$tool', offset: [2, 0, 0], unit: 'mm' },
    { type: 'scale', id: '$tool', factors: [1, 2, 1] },
    { type: 'boolean', operation: 'difference', a: 'object-1', b: '$tool', as: 'cut' },
    { type: 'rename', id: '$cut', name: 'فتحة' },
  ],
}

test('worker executes the reviewed plan and restores its CAD history as one edit', async () => {
  const { client, worker } = await boot()
  const context = client.captureAIScene()!
  assert.deepEqual(context.scene, createAIScene(context.scene.replay))
  assert.equal(context.scene.objects[0].name, 'Box 01')
  assert.equal(context.scene.objects[0].volume, 30_000)

  assert.equal(validateAIPlan(multi, context.scene), multi)
  const applying = client.applyAIPlan(multi, context.revision)
  const duplicate = await client.applyAIPlan(multi, context.revision)
  assert.equal(duplicate.ok, false)
  worker().finish()
  const formatted = await applying
  assert.ok(formatted.ok)
  const result = formatted.scene.objects.at(-1)!
  assert.equal(result.name, 'فتحة')
  assert.equal(result.volume, 28_000)
  assert.deepEqual(formatted.scene.objects.map(object => object.visible), [false, false, true])
  assert.deepEqual(client.exportDesign().commands, [{ type: 'applyAIPlan', plan: multi }])
  assert.deepEqual(client.captureAIScene()!.scene, createAIScene(client.captureAIScene()!.scene.replay))

  const old = worker()
  const pending = client.dispatch({ type: 'rename', id: result.id, name: 'Undelivered' })
  old.crash()
  assert.equal((await pending).ok, false)
  assert.ok(old.terminated)
  const undo = client.dispatch({ type: 'undo' })
  worker().finish()
  const undone = await undo
  assert.ok(undone.ok)
  assert.equal(undone.scene.objects.length, 1)
  assert.deepEqual(undone.scene.selection, ['object-1'])
  assert.equal(undone.scene.canUndo, false)
  const redo = client.dispatch({ type: 'redo' })
  worker().finish()
  const redone = await redo
  assert.ok(redone.ok)
  assert.deepEqual(redone.scene.objects, formatted.scene.objects)
  client.close()
})

test('stale approvals and failed steps leave no geometry, redo history or serial changes', async () => {
  const { client, worker } = await boot()
  const first = client.captureAIScene()!
  const originalBox = first.scene.objects[0]
  const rename = client.dispatch({ type: 'rename', id: originalBox.id, name: 'New' })
  worker().finish()
  await rename
  const undo = client.dispatch({ type: 'undo' })
  worker().finish()
  await undo
  const regenerated = client.captureAIScene()!
  assert.deepEqual(regenerated.scene.objects, first.scene.objects)
  assert.notEqual(regenerated.revision, first.revision)
  assert.equal((await client.applyAIPlan(multi, first.revision)).ok, false)
  assert.equal(worker().pending, undefined)

  const current = client.getView().scene
  const journal = client.exportDesign()
  const failure = client.applyAIPlan({
    status: 'ok',
    steps: [create, { type: 'delete', id: 'object-1' }, { type: 'translate', id: 'object-1', offset: [1, 0, 0], unit: 'mm' }],
  }, regenerated.revision)
  worker().finish()
  const rejected = await failure
  assert.ok(!rejected.ok)
  assert.match(rejected.message, /Plan step 3 failed/)
  assert.equal(client.getView().scene, current)
  assert.deepEqual(client.exportDesign(), journal)
  assert.equal(current.canRedo, true)

  const redoPlan = client.applyAIPlan({ status: 'ok', steps: [{ type: 'redo' }] }, current.revision)
  worker().finish()
  const redone = await redoPlan
  assert.ok(redone.ok)
  assert.equal(redone.scene.objects[0].name, 'New')
  const created = client.dispatch({ type: 'create', unit: 'mm', primitive: { kind: 'cube', size: 2 } })
  worker().finish()
  const applied = await created
  assert.ok(applied.ok)
  assert.equal(applied.createdId, 'object-2')
  client.close()
})

test('the worker validator rejects invalid plans and stale pending work cannot execute twice', async () => {
  const { client, worker } = await boot()
  const context = client.captureAIScene()!
  const invalid = client.applyAIPlan({ status: 'ok', steps: [{ type: 'delete', id: 'absent' }] }, context.revision)
  worker().finish()
  assert.equal((await invalid).ok, false)
  assert.deepEqual(client.captureAIScene(), context)

  const planned = client.applyAIPlan({ status: 'ok', steps: [create] }, context.revision)
  const old = worker()
  const result = old.run(old.pending!)
  client.cancel()
  old.receive(result)
  assert.equal((await planned).ok, false)
  assert.deepEqual(client.captureAIScene(), context)

  const inspection = client.dispatch({ type: 'inspect' })
  worker().finish()
  assert.ok((await inspection).ok)
  assert.deepEqual(client.captureAIScene(), context)
  client.close()
})
