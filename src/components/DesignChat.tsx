import { useRef, useState, type FormEvent } from 'react'

type ChatMessage = {
  id: number
  text: string
  modelReply?: string
}

type DesignChatProps = {
  modelDescription: string
  onWidthChange?: (width: number) => void
}

function DesignChat({ modelDescription, onWidthChange }: DesignChatProps) {
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const [sendStatus, setSendStatus] = useState<'idle' | 'sending' | 'received' | 'failed'>('idle')
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'checking' | 'connected' | 'failed'>('idle')

  async function checkConnection() {
    if (connectionStatus === 'checking') return
    setConnectionStatus('checking')
    try {
      const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error('Health check failed')
      const health = await response.json()
      setConnectionStatus(health?.status === 'ok' ? 'connected' : 'failed')
    } catch {
      setConnectionStatus('failed')
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || sendStatus === 'sending') return
    let modelReply: string | undefined

    if (import.meta.env.DEV) {
      setSendStatus('sending')
      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
          signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) throw new Error('Request failed')
        const result = await response.json()
        if (result?.status !== 'received') {
          throw new Error('Request was not acknowledged')
        }
        if (result.action === 'describeBox') {
          modelReply = modelDescription
        } else if (result.action === 'setBoxWidth') {
          const width = result.width
          if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) {
            throw new Error('Invalid width in server response')
          }
          if (onWidthChange) {
            onWidthChange(width)
            modelReply = `Box 01 width set to ${width} millimeters.`
          } else {
            modelReply = 'Select Box 01 in Models and send the request again.'
          }
        } else if (typeof result.hint === 'string') {
          modelReply = result.hint
        }
        setSendStatus('received')
      } catch {
        setSendStatus('failed')
        return
      }
    }

    setMessages((previous) => [...previous, { id: previous.length + 1, text, modelReply }])
    setDraft('')
    inputRef.current?.focus()
  }

  return (
    <section aria-labelledby="design-chat-title" className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
      <div className="grid min-w-0 gap-8 lg:grid-cols-[0.7fr_1.3fr] lg:gap-12">
        <div>
          <p className="mb-3 font-mono text-[10px] tracking-widest text-lime-900 uppercase">Conversational design / UI preview</p>
          <h2 id="design-chat-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">Start with your idea.</h2>
          <p id="design-chat-help" className="mt-4 max-w-md text-sm leading-relaxed text-stone-600">
            {import.meta.env.DEV
              ? 'Try “Describe my box” or “Set box width to 80 mm”.'
              : 'This is a local chat preview. Your requests appear in the conversation.'}
            {' '}
          </p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-stone-500" />AI not connected
          </p>
          {import.meta.env.DEV && (
            <div className="mt-4">
              <button type="button" onClick={checkConnection} aria-disabled={connectionStatus === 'checking'}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-50">
                Check backend connection
              </button>
              <p role="status" className="mt-2 text-sm text-stone-700">
                {connectionStatus === 'checking' && 'Checking connection…'}
                {connectionStatus === 'connected' && 'Backend is reachable.'}
                {connectionStatus === 'failed' && 'Connection failed. Check that the backend is running and try again.'}
              </p>
            </div>
          )}
          <div className="mt-6 rounded-xl border border-lime-700/15 bg-[#edf5e2] p-4">
            <h3 className="mb-2 text-xs font-semibold text-lime-950">An example design request</h3>
            <p className="text-sm leading-relaxed text-stone-700">
              {import.meta.env.DEV ? 'Describe my box' : '“Make a box 50 × 30 × 20 mm, with a hole through the top.”'}
            </p>
          </div>
        </div>

        <div className="min-w-0">
          <h3 id="chat-history-title" className="mb-4 text-sm font-semibold">Your design messages</h3>
          {messages.length === 0 && (
            <p className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-5 text-sm leading-relaxed text-stone-600">
              Your conversation starts here. Write a request below to try the chat interface.
            </p>
          )}
          <div role="log" aria-labelledby="chat-history-title" aria-relevant="additions" aria-atomic="false">
            <ol className="space-y-3">
              {messages.map((message) => (
                <li key={message.id} className="rounded-xl border border-stone-200 bg-[#f7f7f2] p-4">
                  <p className="mb-2 text-xs font-semibold text-lime-900">You</p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
                  {message.modelReply && (
                    <div className="mt-3 border-t border-stone-200 pt-3">
                      <p className="mb-2 text-xs font-semibold text-lime-900">Editor</p>
                      <p className="text-sm leading-relaxed">{message.modelReply}</p>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>

          <form
            className="mt-6 border-t border-stone-200 pt-5"
            onSubmit={sendMessage}
          >
            <label htmlFor="design-request" className="mb-2 block text-sm font-medium">Write a design request</label>
            <textarea
              ref={inputRef}
              id="design-request"
              rows={3}
              value={draft}
              readOnly={sendStatus === 'sending'}
              aria-describedby="design-chat-help design-chat-input-help"
              placeholder="Describe the shape you want to create…"
              className="block w-full resize-y rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm leading-relaxed transition-colors hover:border-stone-400 focus:border-lime-700 focus:bg-white"
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
              <p id="design-chat-input-help" className="max-w-sm text-xs leading-relaxed text-stone-600">Enter adds a new line. Use Send request to add your message.</p>
              <button
                type="submit"
                disabled={draft.trim() === ''}
                aria-disabled={sendStatus === 'sending' || draft.trim() === ''}
                className="inline-flex min-h-11 items-center gap-3 rounded-xl bg-[#17221c] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-stone-700 disabled:opacity-50"
              >
                Send request <span aria-hidden="true">↑</span>
              </button>
            </div>
            <p role="status" className="mt-2 text-sm text-stone-700">
              {sendStatus === 'sending' && 'Sending request…'}
              {sendStatus === 'received' && 'Request received by the server.'}
              {sendStatus === 'failed' && 'Delivery could not be confirmed. Check the backend and try again.'}
            </p>
            <p className="mt-4 text-xs leading-relaxed text-stone-600">Messages clear when you leave the editor or reload the page.</p>
          </form>
        </div>
      </div>
    </section>
  )
}

export default DesignChat
