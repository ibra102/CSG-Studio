import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type RequestListener } from 'node:http'
import { test } from 'node:test'
import express from 'express'
import { createDesignChat } from '../src/designChat.ts'
import { startSession } from '../src/sessions.ts'

async function listen(handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return { server, url: `http://127.0.0.1:${address.port}` }
}

const context = {
  instruction: '  حرّك Box 01 بمقدار ٥ mm على +X.  ',
  scene: { objects: [{ id: 'object-1', name: 'Box 01' }], selection: ['object-1'], replay: [] },
}

async function startProxy(options: Parameters<typeof createDesignChat>[0]) {
  const app = express()
  app.post('/session', (request, response) => {
    const user = { id: 'fixture-user', firstName: 'Fixture', lastName: null, email: 'fixture@example.test' }
    startSession(request, response, user)
    response.sendStatus(204)
  })
  app.use('/api/chat', createDesignChat(options))
  const proxy = await listen(app)
  const session = await fetch(proxy.url + '/session', { method: 'POST' })
  const cookie = session.headers.getSetCookie()[0].split(';', 1)[0]
  function post(body: unknown = context, headers: Record<string, string> = { Cookie: cookie }) {
    return fetch(proxy.url + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    })
  }
  return { ...proxy, post, cookie }
}

test('authenticated Express forwards the exact instruction and scene but keeps session cookies private', async t => {
  const plans = [
    { status: 'ok', steps: [{ type: 'translate', id: 'object-1', offset: [5, 0, 0], unit: 'mm' }] },
    { status: 'clarify', question: 'ما طول الضلع؟' },
    { status: 'unsupported', reason: 'عملية التنعيم غير مدعومة.' },
  ]
  const requests: unknown[] = []
  const inference = await listen(async (request, response) => {
    assert.equal(request.url, '/v1/plan')
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.cookie, undefined)
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    response.setHeader('Content-Type', 'application/json').end(JSON.stringify(plans[requests.length - 1]))
  })
  t.after(() => inference.server.close())
  const proxy = await startProxy({ serviceUrl: inference.url })
  t.after(() => proxy.server.close())

  assert.equal((await proxy.post(context, {})).status, 401)
  assert.equal((await proxy.post(context, { Cookie: proxy.cookie, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await proxy.post({ ...context, instruction: ' ' })).status, 422)
  for (const plan of plans) {
    const response = await proxy.post()
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(await response.json(), plan)
  }
  assert.deepEqual(requests, plans.map(() => context))
})

test('Express maps timeouts, busy service and invalid upstream replies to stable errors', async t => {
  let unlock!: () => void
  const gate = new Promise<void>(resolve => { unlock = resolve })
  let accept!: () => void
  const accepted = new Promise<void>(resolve => { accept = resolve })
  const fetcher: typeof fetch = async (_url, init) => {
    const { instruction } = JSON.parse(String(init?.body))
    if (instruction === 'slow') {
      accept()
      await Promise.race([gate, new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      })])
    }
    if (instruction === 'limit') return Response.json({ error: { code: 'prompt_too_long' } }, { status: 422 })
    if (instruction === 'down') throw new TypeError('connection failed')
    if (instruction === 'waiting') return Response.json({ error: { code: 'model_busy' } }, { status: 503 })
    if (instruction === 'invalid') return new Response('not JSON', { status: 200 })
    return Response.json({ status: 'clarify', question: 'Which size?' })
  }
  const proxy = await startProxy({ serviceUrl: 'http://inference.test', fetcher, timeoutMs: 250 })
  t.after(() => { unlock(); proxy.server.close() })
  const slow = proxy.post({ ...context, instruction: 'slow' })
  await accepted
  const busy = await proxy.post()
  assert.equal(busy.status, 503)
  assert.equal((await busy.json()).error.code, 'model_busy')
  const timedOut = await slow
  assert.equal(timedOut.status, 504)
  assert.equal((await timedOut.json()).error.code, 'generation_timeout')

  for (const [instruction, status, code] of [
    ['limit', 422, 'prompt_too_long'],
    ['down', 503, 'service_unavailable'],
    ['waiting', 503, 'model_busy'],
    ['invalid', 502, 'invalid_model_output'],
  ] as const) {
    const response = await proxy.post({ ...context, instruction })
    assert.equal(response.status, status)
    assert.equal((await response.json()).error.code, code)
  }
  assert.equal((await proxy.post()).status, 200)
})

test('authenticated chat remains optional when the inference endpoint is missing or misconfigured', async t => {
  for (const serviceUrl of [undefined, 'invalid-url', 'file:///private']) {
    const proxy = await startProxy({ serviceUrl })
    t.after(() => proxy.server.close())
    const response = await proxy.post()
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'service_unavailable')
  }
})
