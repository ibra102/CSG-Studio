import { useEffect, useRef, useState } from 'react'

type GoogleIdentity = {
  initialize: (options: { client_id: string; callback: (reply: { credential: string }) => void }) => void
  renderButton: (element: HTMLElement, options: { theme: 'outline'; text: 'continue_with'; size: 'large' }) => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}

let identity: Promise<GoogleIdentity | null> | undefined
let handleCredential: ((credential: string) => void) | undefined

async function loadGoogle() {
  const response = await fetch('/api/auth/google')
  if (!response.ok) throw new Error()
  const { clientId } = await response.json()
  if (!clientId) return null
  const script = document.createElement('script')
  script.src = 'https://accounts.google.com/gsi/client'
  script.async = true
  await new Promise<void>((resolve, reject) => {
    script.onload = () => resolve()
    script.onerror = reject
    document.head.appendChild(script)
  })
  const google = window.google!.accounts.id
  google.initialize({ client_id: clientId, callback: reply => handleCredential?.(reply.credential) })
  return google
}

export default function GoogleSignIn({ onCredential, disabled }: {
  onCredential: (credential: string) => void
  disabled: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    handleCredential = disabled ? undefined : onCredential
    return () => { handleCredential = undefined }
  }, [disabled, onCredential])

  useEffect(() => {
    const target = container.current!
    let active = true
    identity ??= loadGoogle()
    void identity.then(google => {
      if (!active) return
      if (!google) setMessage('Google sign-in is not configured yet.')
      else google.renderButton(target, { theme: 'outline', text: 'continue_with', size: 'large' })
    }).catch(() => {
      identity = undefined
      if (active) setMessage('Google sign-in is unavailable. Try again later.')
    })
    return () => {
      active = false
      target.replaceChildren()
    }
  }, [])

  return (
    <div className="mt-6">
      <div ref={container} inert={disabled} className="flex justify-center" />
      {message && <p role="status" className="text-center text-sm text-stone-600">{message}</p>}
      {!message && <div className="mt-5 flex items-center gap-3 text-sm text-stone-600">
        <span className="h-px flex-1 bg-stone-200" />or use email<span className="h-px flex-1 bg-stone-200" />
      </div>}
    </div>
  )
}
