import { useState, type FormEvent } from 'react'

export type Account = {
  id: string
  email: string
  firstName: string | null
  lastName: string | null
}

type AccountPageProps = {
  mode: 'signin' | 'signup'
  onBackToHome: () => void
  onSwitchMode: () => void
  onAuthenticated: (user: Account) => void
}

function AccountPage({ mode, onBackToHome, onSwitchMode, onAuthenticated }: AccountPageProps) {
  const isSignUp = mode === 'signup'
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return

    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get('password'))
    const length = Array.from(password).length
    if (isSignUp && (length < 15 || length > 128)) {
      setFeedback('Use a password between 15 and 128 characters.')
      form.querySelector<HTMLInputElement>('input[type="password"]')?.focus()
      return
    }

    setIsSubmitting(true)
    setFeedback(isSignUp ? 'Creating your account…' : 'Signing in…')
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(fields)),
        signal: AbortSignal.timeout(15000),
      })
      if (response.ok) {
        const { user } = await response.json()
        onAuthenticated(user)
      } else if ([400, 401, 409].includes(response.status)) {
        const result = await response.json()
        setFeedback(typeof result.error === 'string' ? result.error : 'Check your details and try again.')
      } else {
        setFeedback('The account service is temporarily unavailable. Please try again later.')
      }
    } catch {
      setFeedback('Could not reach the account service. Check your connection and try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = 'mt-2 w-full rounded-xl border border-stone-400 bg-white px-4 py-3 text-stone-900 focus:outline-2 focus:outline-lime-800'

  return (
    <main className="mx-auto max-w-lg px-5 py-8 sm:py-16">
      <button type="button" disabled={isSubmitting} onClick={onBackToHome} className="text-sm font-semibold text-lime-900 hover:underline">
        <span aria-hidden="true">← </span>Back to CSG Studio
      </button>
      <section aria-labelledby="account-title" className="mt-6 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
        <h1 id="account-title" tabIndex={-1} className="text-4xl font-bold tracking-tight text-[#17221c]">
          {isSignUp ? 'Create an account' : 'Sign in'}
        </h1>
        <form method="post" onSubmit={handleSubmit} className="mt-7 space-y-5">
          {isSignUp && (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="first-name" className="font-semibold">First name</label>
                <input id="first-name" name="firstName" type="text" autoComplete="given-name" dir="auto"
                  required pattern={'.*\\S.*'} title="Enter your first name." maxLength={100} readOnly={isSubmitting} className={inputClass} />
              </div>
              <div>
                <label htmlFor="last-name" className="font-semibold">Last name</label>
                <input id="last-name" name="lastName" type="text" autoComplete="family-name" dir="auto"
                  required pattern={'.*\\S.*'} title="Enter your last name." maxLength={100} readOnly={isSubmitting} className={inputClass} />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="account-email" className="font-semibold">Email address</label>
            <input id="account-email" name="email" type="email" autoComplete="username" required maxLength={254} readOnly={isSubmitting} className={inputClass} />
          </div>
          <div>
            <label htmlFor="account-password" className="font-semibold">Password</label>
            <input id="account-password" name="password" type="password" required
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              aria-describedby={isSignUp ? 'password-hint' : undefined}
              readOnly={isSubmitting} className={inputClass} />
            {isSignUp && <p id="password-hint" className="mt-2 text-sm text-stone-600">Use 15 to 128 characters.</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="w-full rounded-xl bg-[#17221c] px-5 py-3 font-semibold text-white hover:bg-stone-700 disabled:bg-stone-600">
            {isSignUp ? 'Create account' : 'Sign in'}
          </button>
          <p role="status" className="text-sm font-medium text-stone-800 empty:m-0">{feedback}</p>
        </form>
        <p className="mt-6 border-t border-stone-200 pt-5 text-sm text-stone-700">
          {isSignUp ? 'Already have an account? ' : 'New to CSG Studio? '}
          <button type="button" disabled={isSubmitting} onClick={onSwitchMode} className="font-semibold text-lime-900 underline">
            {isSignUp ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </main>
  )
}

export default AccountPage
