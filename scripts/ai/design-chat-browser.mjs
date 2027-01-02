import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { performance } from 'node:perf_hooks'

const { firefox } = await import(process.env.CSG_PLAYWRIGHT_MODULE ?? 'playwright')
const base = process.env.CSG_EDITOR_URL ?? 'http://127.0.0.1:5173'
const real = process.argv.includes('--real')
const unavailableOnly = process.argv.includes('--unavailable')
const deadline = real ? 150_000 : 15_000
const instruction = '  أنشئ أداة ثم اطرحها من Box 01.  '
const cut = {
  status: 'ok',
  steps: [
    { type: 'create', primitive: { kind: 'cube', size: 10 }, unit: 'mm', as: 'tool' },
    { type: 'translate', id: '$tool', offset: [2, 0, 0], unit: 'mm' },
    { type: 'boolean', operation: 'difference', a: 'object-1', b: '$tool', name: 'النتيجة' },
  ],
}
const fixtureRequests = []
let server
if (!real && !unavailableOnly) {
  server = createServer(async (request, response) => {
    assert.equal(request.url, '/v1/plan')
    assert.equal(request.headers.cookie, undefined)
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    fixtureRequests.push(body)
    response.setHeader('Content-Type', 'application/json')
    const cases = {
      clarify: { status: 'clarify', question: 'ما طول الضلع؟' },
      unsupported: { status: 'unsupported', reason: 'الأمر غير مدعوم.' },
      failure: {
        status: 'ok',
        steps: [cut.steps[0], { type: 'delete', id: 'object-1' }, { type: 'translate', id: 'object-1', offset: [1, 0, 0], unit: 'mm' }],
      },
      invalid: { status: 'ok', steps: [{ type: 'delete', id: 'missing' }] },
    }
    if (body.instruction === 'timeout' || body.instruction === 'unavailable') {
      response.statusCode = body.instruction === 'timeout' ? 504 : 503
      response.end(JSON.stringify({ error: { code: 'fixture' } }))
    } else {
      if (body.instruction === instruction) await new Promise(resolve => setTimeout(resolve, 150))
      response.end(JSON.stringify(cases[body.instruction] ?? cut))
    }
  }).listen(Number(process.env.CSG_CHAT_FIXTURE_PORT ?? 18012), '127.0.0.1')
  await once(server, 'listening')
}

let browser
try {
  browser = await firefox.launch({ headless: true })
  const context = await browser.newContext()
  const email = `design-chat-${randomUUID()}@example.test`
  const signup = await context.request.post(base + '/api/auth/signup', {
    data: { firstName: 'Design', lastName: 'Chat', email, password: 'A local design chat test password' },
  })
  assert.equal(signup.status(), 201, await signup.text())
  const page = await context.newPage()
  if (process.env.CSG_CHAT_DEBUG) {
    page.on('response', response => {
      if (response.url().includes('/api/')) console.error(response.status(), new URL(response.url()).pathname)
    })
    page.on('requestfailed', request => {
      if (request.url().includes('/api/')) console.error(request.failure()?.errorText, new URL(request.url()).pathname)
    })
  }
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(base)
  await page.getByRole('button', { name: 'Start creating' }).click()
  const conversation = page.getByRole('log', { name: 'Design conversation' })
  const models = page.getByRole('region', { name: /Models/ })
  const editor = page.getByRole('main')
  const input = page.getByRole('textbox', { name: 'Write a design request' })
  const sendButton = page.getByRole('button', { name: 'Send request' })
  const apply = page.getByRole('button', { name: 'Apply plan' })
  const discard = page.getByRole('button', { name: 'Discard plan' })
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const model = name => models.getByRole('button', { name })
  const send = async text => {
    await input.fill(text)
    await sendButton.click({ timeout: deadline })
  }
  async function show(text, scope = conversation) {
    await scope.getByText(text, { exact: true }).last().waitFor({ timeout: deadline })
  }

  await model(/Box 01/).waitFor()
  if (real) {
    const timings = []
    for (const [language, text, requested] of [
      ['en', 'Create a cuboid with width 20 mm, height 26 mm, and depth 20 mm.', [20, 26, 20]],
      ['ar', 'أنشئ مكعبًا طول ضلعه ٢٠ مم.', [20, 20, 20]],
    ]) {
      const start = performance.now()
      const pending = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/chat' && response.request().method() === 'POST',
      { timeout: deadline })
      await send(text)
      const response = await pending
      const plan = await response.json()
      if (language === 'en') {
        assert.equal(response.status(), 200, JSON.stringify(plan))
        assert.equal(plan.status, 'ok', JSON.stringify(plan))
      }
      if (!response.ok() || plan.status !== 'ok') {
        timings.push({ language, httpStatus: response.status(), outcome: plan.status ?? plan.error?.code })
        continue
      }

      await apply.waitFor({ timeout: deadline })
      const reviewed = performance.now()
      const [command] = plan.steps
      const primitive = command.primitive
      const dimensions = plan.steps.length === 1 && command.type === 'create' && (
        primitive?.kind === 'cube' ? Array(3).fill(primitive.size) :
          primitive?.kind === 'cuboid' ? [primitive.width, primitive.height, primitive.depth] : false
      )
      if (language === 'en') assert.ok(dimensions, JSON.stringify(plan))
      if (!dimensions) {
        timings.push({ language, httpStatus: 200, outcome: 'unexpected_plan', toReviewMs: Math.round(reviewed - start) })
        await discard.click()
        continue
      }
      const createdModel = model(command.name ?? (primitive.kind === 'cube' ? /Cube \d+/ : /Cuboid \d+/))
      assert.equal(await createdModel.count(), 0, 'The model may only appear after approval')
      const confirming = performance.now()
      await apply.click()
      await show('Plan applied.')
      await createdModel.waitFor()
      const displayDimensions = ` · ${dimensions.join(' × ')} mm`
      await editor.getByText(displayDimensions.trim(), { exact: false }).waitFor()
      timings.push({ language, outcome: 'applied', requested, dimensions,
        toReviewMs: Math.round(reviewed - start), confirmationMs: Math.round(performance.now() - confirming) })
      await undo.click()
      await createdModel.waitFor({ state: 'detached' })
    }
    console.log(JSON.stringify({ mode: 'real', timings }))
  } else if (unavailableOnly) {
    await send('Create a cube with 20 mm sides.')
    await show('The AI service is unavailable. You can still use the manual CAD tools.')
    await page.getByRole('button', { name: 'Add Cube' }).click()
    await model(/Cube/).waitFor()
    await undo.click()
    await model(/Cube/).waitFor({ state: 'detached' })
    console.log(JSON.stringify({ mode: 'unavailable', manualCadAndUndo: 'passed' }))
  } else {
    const start = performance.now()
    await input.fill(instruction)
    assert.equal(await input.evaluate(node => getComputedStyle(node).direction), 'rtl')
    await sendButton.evaluate(button => { button.click(); button.click() })
    await apply.waitFor()
    const reviewed = performance.now()
    assert.equal(fixtureRequests.length, 1)
    assert.equal(fixtureRequests[0].instruction, instruction)
    const requestedScene = fixtureRequests[0].scene
    assert.deepEqual(requestedScene.selection, ['object-1'])
    assert.deepEqual(requestedScene.objects[0].bounds, { min: [-25, -15, -10], max: [25, 15, 10] })
    assert.equal(requestedScene.replay[0].name, 'Box 01')
    assert.equal(await model(/النتيجة/).count(), 0)
    await apply.evaluate(button => { button.click(); button.click() })
    await show('Plan applied.')
    await model(/النتيجة/).waitFor()
    const confirmationMs = Math.round(performance.now() - reviewed)
    await undo.click()
    await model(/النتيجة/).waitFor({ state: 'detached' })
    await model(/Box 01/).waitFor()
    assert.equal(await undo.isDisabled(), true)
    await page.getByRole('button', { name: 'Redo', exact: true }).click()
    await model(/النتيجة/).waitFor()
    await undo.click()
    await model(/Box 01/).waitFor()

    await send('cancel')
    await discard.click()
    await show('Plan discarded.')
    assert.equal(await model(/النتيجة/).count(), 0)

    await send('stale')
    await apply.waitFor()
    await page.getByRole('button', { name: 'Add Cube' }).click()
    await show('The scene changed after this request. Send it again to get a plan for the current scene.')
    assert.equal(await apply.isDisabled(), true)
    await discard.click()
    await undo.click()
    await model(/Cube/).waitFor({ state: 'detached' })

    for (const [text, expected] of [
      ['clarify', 'ما طول الضلع؟'],
      ['unsupported', 'الأمر غير مدعوم.'],
      ['invalid', 'The model returned an invalid design plan. Please try again.'],
      ['timeout', 'The AI service timed out. Try again with a shorter request.'],
      ['unavailable', 'The AI service is unavailable. You can still use the manual CAD tools.'],
    ]) {
      await send(text)
      await show(expected)
      if (text === 'clarify' || text === 'unsupported') {
        assert.equal(await conversation.getByText(expected, { exact: true }).evaluate(node => getComputedStyle(node).direction), 'rtl')
      }
      assert.equal(await apply.count(), 0)
    }

    await send('failure')
    await apply.click()
    await show('Plan step 3 failed. Check the editing parameters. That model no longer exists.')
    assert.equal(await model(/Cube/).count(), 0)
    await model(/Box 01/).waitFor()
    assert.equal(await undo.isDisabled(), true)
    await page.getByRole('button', { name: 'Add Cube' }).click()
    await model(/Cube/).waitFor()
    console.log(JSON.stringify({ mode: 'mock', attemptedRequests: fixtureRequests.length, toReviewMs: Math.round(reviewed - start), confirmationMs }))
  }
  assert.deepEqual(pageErrors, [])
} finally {
  await browser?.close()
  server?.close()
}
