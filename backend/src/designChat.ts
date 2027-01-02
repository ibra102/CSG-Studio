import express, { type ErrorRequestHandler } from 'express'
import { sessionUser } from './sessions.ts'

type InferenceOptions = { serviceUrl?: string; timeoutMs?: number; fetcher?: typeof fetch }

const errors = {
  auth_required: [401, 'Sign in to use Design Chat.'],
  forbidden: [403, 'This request must come from CSG Studio.'],
  invalid_request: [422, 'Enter a design instruction with a valid CAD scene.'],
  prompt_too_long: [422, 'The instruction and scene are too large for Design Chat.'],
  invalid_model_output: [502, 'The model returned an invalid design plan.'],
  model_busy: [503, 'The AI service is busy. Try again shortly.'],
  service_unavailable: [503, 'The AI service is unavailable. You can still edit the scene manually.'],
  generation_timeout: [504, 'The AI service timed out. Try again with a shorter request.'],
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createDesignChat({ serviceUrl, timeoutMs = 125_000, fetcher = fetch }: InferenceOptions = {}) {
  const router = express.Router()
  const origin = serviceUrl ? URL.parse(serviceUrl) : null
  const target = origin && (origin.protocol === 'http:' || origin.protocol === 'https:') && !origin.username && !origin.password
    ? new URL('/v1/plan', origin)
    : null
  const active = new Set<string>()

  router.use((request, response, next) => {
    response.set('Cache-Control', 'no-store')
    const code = request.get('Sec-Fetch-Site') === 'cross-site' ? 'forbidden' : !sessionUser(request) ? 'auth_required' : null
    if (code) {
      const [status, message] = errors[code]
      response.status(status).json({ error: { code, message } })
      return
    }
    next()
  })

  router.post('/', express.json({ limit: '144kb' }), async (request, response) => {
    function fail(code: keyof typeof errors) {
      if (response.destroyed) return
      const [status, message] = errors[code]
      response.status(status).json({ error: { code, message } })
    }

    // The same session can expire while the request body is being received.
    const user = sessionUser(request)
    if (!user) return fail('auth_required')
    if (!target) return fail('service_unavailable')
    if (active.has(user.id)) return fail('model_busy')
    const { instruction, scene } = request.body ?? {}
    if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 16_384 ||
        !isRecord(scene) || !Array.isArray(scene.objects) || !Array.isArray(scene.selection) || !Array.isArray(scene.replay)) {
      return fail('invalid_request')
    }

    const disconnected = new AbortController()
    const timeout = AbortSignal.timeout(timeoutMs)
    const onClose = () => disconnected.abort()
    response.once('close', onClose)
    active.add(user.id)
    try {
      const upstream = await fetcher(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, scene }),
        redirect: 'error',
        signal: AbortSignal.any([timeout, disconnected.signal]),
      })
      if (!upstream.ok) {
        if (upstream.status === 504) return fail('generation_timeout')
        if (upstream.status === 502) return fail('invalid_model_output')
        const body: unknown = await upstream.json().catch(() => undefined)
        if (timeout.aborted) return fail('generation_timeout')
        const code = isRecord(body) && isRecord(body.error) ? body.error.code : undefined
        if (upstream.status === 422) return fail(code === 'prompt_too_long' ? 'prompt_too_long' : 'invalid_request')
        return fail(code === 'model_busy' ? 'model_busy' : 'service_unavailable')
      }
      const plan: unknown = await upstream.json().catch(() => undefined)
      if (timeout.aborted) return fail('generation_timeout')
      if (!isRecord(plan) || !['ok', 'clarify', 'unsupported'].some(status => status === plan.status)) {
        return fail('invalid_model_output')
      }
      if (!response.destroyed) response.json(plan)
    } catch {
      fail(timeout.aborted ? 'generation_timeout' : 'service_unavailable')
    } finally {
      response.off('close', onClose)
      active.delete(user.id)
    }
  })

  const invalidBody: ErrorRequestHandler = (error, _request, response, next) => {
    if (error.status !== 400 && error.status !== 413) return next(error)
    const code = error.status === 413 ? 'prompt_too_long' : 'invalid_request'
    const [status, message] = errors[code]
    response.status(status).json({ error: { code, message } })
  }
  router.use(invalidBody)
  return router
}
