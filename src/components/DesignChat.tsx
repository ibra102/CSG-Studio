import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { CadClient } from '../cad/client.ts'
import { validateAIPlan, type AIPlan } from '../ai/plan.ts'
import type { AIScene } from '../ai/scene-context.ts'
import AIPlanReview from './AIPlanReview.tsx'

type Review = { kind: 'review'; plan: Extract<AIPlan, { status: 'ok' }>; scene: AIScene; revision: number }
type Reply =
  | { kind: 'planning' | 'applying' }
  | { kind: 'notice'; label: string; text: string; error?: boolean }
  | Review
type Message = { id: number; instruction: string; reply: Reply }

const messageStyle = 'whitespace-pre-wrap text-start text-sm leading-relaxed [overflow-wrap:anywhere]'
const button = 'min-h-10 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50'
const primary = 'min-h-10 rounded-lg bg-[#17221c] px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
const stale = 'The scene changed after this request. Send it again to get a plan for the current scene.'
const invalid = 'The model returned an invalid design plan. Please try again.'
const unavailable = 'The AI service is unavailable. You can still use the manual CAD tools.'
const timeout = 'The AI service timed out. Try again with a shorter request.'

function errorMessage(status: number, code?: string): string {
  if (status === 401) return 'Your session expired. Sign in again to use Design Chat.'
  if (status === 504) return timeout
  if (status === 502 && code === 'invalid_model_output') return invalid
  if (status === 422 && code === 'prompt_too_long') return 'The scene and instruction are too large for the model.'
  if (status === 422) return 'The instruction or scene could not be sent. Check your request and try again.'
  if (code === 'model_busy') return 'The AI service is processing another request. Try again shortly.'
  return unavailable
}

function DesignChat({ client, signedIn, revision, cadBusy }: {
  client: CadClient; signedIn: boolean; revision: number; cadBusy: boolean
}) {
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [notice, setNotice] = useState('')
  const nextId = useRef(0)
  const chat = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const reviewTitle = useRef<HTMLHeadingElement>(null)
  const active = useRef<
    { kind: 'request'; controller: AbortController } | { kind: 'approval'; id: number; review: Review } | { kind: 'execution' } | null
  >(null)
  const latest = messages.at(-1)?.reply
  const locked = latest?.kind === 'planning' || latest?.kind === 'review' || latest?.kind === 'applying'

  useEffect(() => () => {
    if (active.current?.kind === 'request') active.current.controller.abort()
    active.current = null
  }, [])

  useEffect(() => {
    const focused = document.activeElement
    if (!chat.current?.contains(focused) && focused !== document.body) return
    if (latest?.kind === 'review') reviewTitle.current?.focus()
    if (latest?.kind === 'notice') input.current?.focus()
  }, [latest])

  function reply(id: number, update: Reply) {
    setMessages(previous => previous.map(message => message.id === id ? { ...message, reply: update } : message))
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!signedIn || !draft.trim() || active.current) return
    const context = client.captureAIScene()
    if (!context) {
      setNotice('Wait for the CAD scene to finish loading or processing, then try again.')
      return
    }
    const instruction = draft
    const id = ++nextId.current
    const controller = new AbortController()
    const request = { kind: 'request', controller } as const
    const deadline = AbortSignal.timeout(145_000)
    active.current = request
    setNotice('')
    setDraft('')
    setMessages(previous => [...previous, { id, instruction, reply: { kind: 'planning' } }])

    function showError(text: string) {
      reply(id, { kind: 'notice', label: 'Design Chat', text, error: true })
      setDraft(instruction)
    }

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, scene: context.scene }),
        signal: AbortSignal.any([controller.signal, deadline]),
      })
      const output = await response.json().catch(() => undefined)
      if (controller.signal.aborted) return
      if (deadline.aborted) return showError(timeout)
      if (!response.ok) return showError(errorMessage(response.status, output?.error?.code))

      let plan: AIPlan
      try {
        plan = validateAIPlan(output, context.scene)
      } catch {
        return showError(invalid)
      }
      if (client.getView().scene.revision !== context.revision) return showError(stale)
      if (plan.status === 'clarify') {
        reply(id, { kind: 'notice', label: 'Clarification', text: plan.question })
      } else if (plan.status === 'unsupported') {
        reply(id, { kind: 'notice', label: 'Unsupported request', text: plan.reason })
      } else {
        const review: Review = { kind: 'review', plan, ...context }
        active.current = { kind: 'approval', id, review }
        reply(id, review)
      }
    } catch {
      if (!controller.signal.aborted) showError(deadline.aborted ? timeout : unavailable)
    } finally {
      if (active.current === request) active.current = null
    }
  }

  async function confirm(id: number) {
    const approval = active.current
    if (!signedIn || approval?.kind !== 'approval' || approval.id !== id) return
    const current = client.getView()
    if (current.scene.revision !== approval.review.revision) {
      active.current = null
      reply(id, { kind: 'notice', label: 'Expired plan', text: stale, error: true })
      return
    }
    if (current.busy) return
    const execution = { kind: 'execution' } as const
    active.current = execution
    reply(id, { kind: 'applying' })
    const outcome = await client.applyAIPlan(approval.review.plan, approval.review.revision)
    if (active.current !== execution) return
    active.current = null
    reply(id, outcome.ok
      ? { kind: 'notice', label: 'Design Chat', text: 'Plan applied.' }
      : { kind: 'notice', label: 'Plan failed', text: outcome.message, error: true })
  }

  function cancel(id: number) {
    if (active.current?.kind !== 'approval' || active.current.id !== id) return
    active.current = null
    reply(id, { kind: 'notice', label: 'Design Chat', text: 'Plan discarded.' })
  }

  return (
    <section ref={chat} aria-labelledby="design-chat-title" className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
      <h2 id="design-chat-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight">Design Chat</h2>
      <p id="design-chat-help" className="mb-5 mt-2 text-sm text-stone-600">
        {signedIn ? 'Describe a CAD edit in English or Arabic, then review the proposed commands.' : 'Sign in from the home page to use Design Chat.'}
      </p>
      <div role="log" aria-label="Design conversation" aria-relevant="additions text">
        <ol className="space-y-3">
          {messages.map(({ id, instruction, reply: item }) => (
            <li key={id} className="rounded-xl border border-stone-200 bg-[#f7f7f2] p-4">
              <p className="mb-1 text-xs font-semibold text-lime-900">You</p>
              <p dir="auto" className={messageStyle}>{instruction}</p>
              {item.kind === 'planning' && <p role="status" className="mt-3 text-sm">Generating a design plan…</p>}
              {item.kind === 'applying' && <p role="status" className="mt-3 text-sm">Applying plan…</p>}
              {item.kind === 'notice' && (
                <div className="mt-3 border-t border-stone-200 pt-3">
                  <p className={`mb-1 text-xs font-semibold ${item.error ? 'text-red-800' : 'text-lime-900'}`}>{item.label}</p>
                  <p role={item.error ? 'alert' : undefined} dir="auto" className={messageStyle}>{item.text}</p>
                </div>
              )}
              {item.kind === 'review' && (
                <section aria-label="Review design plan" className="mt-3 border-t border-stone-200 pt-3">
                  <h3 ref={reviewTitle} tabIndex={-1} className="mb-2 text-sm font-semibold">Review plan</h3>
                  <AIPlanReview steps={item.plan.steps} scene={item.scene} />
                  {revision !== item.revision && <p role="status" className="mt-3 text-sm text-red-800">{stale}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" className={primary} disabled={!signedIn || cadBusy || revision !== item.revision}
                      onClick={() => void confirm(id)}>Apply plan</button>
                    <button type="button" className={button} onClick={() => cancel(id)}>Discard plan</button>
                  </div>
                </section>
              )}
            </li>
          ))}
        </ol>
      </div>
      <form className="mt-5" onSubmit={sendMessage}>
        <label htmlFor="design-request" className="mb-2 block text-sm font-medium">Write a design request</label>
        <textarea ref={input} id="design-request" dir="auto" rows={3} value={draft} maxLength={16_384} readOnly={locked}
          disabled={!signedIn} aria-describedby="design-chat-help"
          placeholder="Create a cube with 20 mm sides."
          className="block w-full resize-y rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-start text-sm"
          onChange={event => { setNotice(''); setDraft(event.currentTarget.value) }} />
        <button type="submit" disabled={!signedIn || !draft.trim() || locked || cadBusy} className={`${primary} mt-3`}>Send request</button>
        {notice && <p role="status" className="mt-2 text-sm text-stone-700">{notice}</p>}
      </form>
    </section>
  )
}

export default DesignChat
