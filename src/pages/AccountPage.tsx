import { useEffect, useState, type FormEvent } from 'react'
import GoogleSignIn from '../components/GoogleSignIn'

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
  const [step, setStep] = useState<'account' | 'forgot-password' | 'reset-password'>('account')
  const [email, setEmail] = useState('')
  const recovering = step !== 'account'
  const needsNewPassword = isSignUp || step === 'reset-password'
  const title = step === 'forgot-password' ? 'Forgot password?' : step === 'reset-password' ? 'Set a new password'
    : isSignUp ? 'Create an account' : 'Sign in'
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    document.getElementById('account-title')?.focus()
  }, [step])

  async function submit(action: string, data: Record<string, string>) {
    if (isSubmitting) return
    setIsSubmitting(true)
    setFeedback(recovering ? 'Processing your request…' : action === 'signup' ? 'Creating your account…' : 'Signing in…')
    try {
      const response = await fetch(`/api/auth/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(15000),
      })
      if (response.status === 202 && action === 'forgot-password') {
        setStep('reset-password')
        setFeedback('If this email has a password account, a code will arrive shortly. Check your spam folder too.')
      } else if (response.status === 204 && action === 'reset-password') {
        setStep('account')
        setFeedback('Your password was changed. Sign in with your new password.')
      } else if (response.ok) {
        const { user } = await response.json()
        onAuthenticated(user)
      } else if (response.status === 403) {
        setFeedback('Sign-in request blocked. Open the site in a new tab and try again.')
      } else if (response.status === 413) {
        setFeedback('The account request was too large. Please try again.')
      } else if (response.status >= 500 && response.status !== 503) {
        setFeedback(`The account server could not complete the request (HTTP ${response.status}). Please try again.`)
      } else {
        const result = await response.json().catch(() => null)
        setFeedback(typeof result?.error === 'string' ? result.error : `Account request failed (HTTP ${response.status}).`)
      }
    } catch {
      setFeedback('Could not reach the account service. Check your connection and try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const length = Array.from(String(fields.get('password'))).length
    if (needsNewPassword && (length < 15 || length > 128)) {
      setFeedback('Use a password between 15 and 128 characters.')
      form.querySelector<HTMLInputElement>('input[type="password"]')?.focus()
      return
    }
    const data = Object.fromEntries(fields) as Record<string, string>
    void submit(recovering ? step : mode, data)
  }

  const inputClass = 'mt-2 w-full rounded-xl border border-stone-400 bg-white px-4 py-3 text-stone-900 focus:outline-2 focus:outline-lime-800'

  return (
    <main className="mx-auto max-w-lg px-5 py-8 sm:py-16">
      <button type="button" disabled={isSubmitting} onClick={onBackToHome} className="text-sm font-semibold text-lime-900 hover:underline">
        <span aria-hidden="true">← </span>Back to CSG Studio
      </button>
      <section aria-labelledby="account-title" className="mt-6 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
        <h1 id="account-title" tabIndex={-1} className="text-4xl font-bold tracking-tight text-[#17221c]">
          {title}
        </h1>
        {!recovering && <GoogleSignIn disabled={isSubmitting} onCredential={credential => void submit('google', { credential })} />}
        {step === 'forgot-password' && <p className="mt-4 text-sm text-stone-700">Enter your account email to request a six-digit code. If you joined with Google, use Continue with Google to sign in.</p>}
        <form key={step} method="post" onSubmit={handleSubmit} className="mt-5 space-y-5">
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
            <input id="account-email" name="email" type="email" autoComplete="username" required maxLength={254}
              value={email} onChange={event => setEmail(event.currentTarget.value)}
              readOnly={isSubmitting || step === 'reset-password'} className={inputClass} />
          </div>
          {step === 'reset-password' && <div>
            <label htmlFor="reset-code" className="font-semibold">Email code</label>
            <input id="reset-code" name="code" inputMode="numeric" autoComplete="one-time-code" required
              pattern="[0-9]{6}" maxLength={6} aria-describedby="code-hint" readOnly={isSubmitting}
              className={`${inputClass} font-mono text-xl tracking-[0.35em]`} />
            <p id="code-hint" className="mt-2 text-sm text-stone-600">Enter all six digits within 10 minutes.</p>
          </div>}
          {step !== 'forgot-password' && <div>
            <label htmlFor="account-password" className="font-semibold">{recovering ? 'New password' : 'Password'}</label>
            <input id="account-password" name="password" type="password" required
              autoComplete={needsNewPassword ? 'new-password' : 'current-password'}
              aria-describedby={needsNewPassword ? 'password-hint' : undefined}
              readOnly={isSubmitting} className={inputClass} />
            {needsNewPassword && <p id="password-hint" className="mt-2 text-sm text-stone-600">Use 15 to 128 characters.</p>}
          </div>}
          {!isSignUp && !recovering && <button type="button" disabled={isSubmitting}
            className="text-sm font-semibold text-lime-900 underline"
            onClick={() => { setFeedback(''); setStep('forgot-password') }}>Forgot password?</button>}
          <button type="submit" disabled={isSubmitting} className="w-full rounded-xl bg-[#17221c] px-5 py-3 font-semibold text-white hover:bg-stone-700 disabled:bg-stone-600">
            {step === 'forgot-password' ? 'Send code' : step === 'reset-password' ? 'Reset password' : isSignUp ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p role="status" className="mt-4 text-sm font-medium text-stone-800 empty:m-0">{feedback}</p>
        {recovering ? <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-stone-200 pt-5 text-sm font-semibold text-lime-900">
          <button type="button" disabled={isSubmitting} className="underline"
            onClick={() => { setFeedback(''); setStep('account') }}>Back to sign in</button>
          {step === 'reset-password' && <button type="button" disabled={isSubmitting} className="underline"
            onClick={() => { setFeedback('Wait one minute between requests.'); setStep('forgot-password') }}>Request another code</button>}
        </div> : <p className="mt-6 border-t border-stone-200 pt-5 text-sm text-stone-700">
          {isSignUp ? 'Already have an account? ' : 'New to CSG Studio? '}
          <button type="button" disabled={isSubmitting} onClick={onSwitchMode} className="font-semibold text-lime-900 underline">
            {isSignUp ? 'Sign in' : 'Create an account'}
          </button>
        </p>}
      </section>
    </main>
  )
}

export default AccountPage
