import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import HomePage from './pages/HomePage'
import AccountPage, { type Account } from './pages/AccountPage'
import EditorPage from './pages/EditorPage'
import PrintPreparationPage from './pages/PrintPreparationPage'
import { CadClient } from './cad/client'

type Page = 'home' | 'editor' | 'print' | 'signin' | 'signup'

const pageHeadingIds: Record<Page, string> = {
  home: 'home-title',
  signin: 'account-title',
  signup: 'account-title',
  editor: 'editor-title',
  print: 'print-title',
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [client] = useState(() => new CadClient())
  const [designName, setDesignName] = useState('Untitled model')
  const [designId] = useState(() => crypto.randomUUID())
  const view = useSyncExternalStore(client.subscribe, client.getView)
  const [layerHeight, setLayerHeight] = useState<number | ''>(0.2)
  const [infillDensity, setInfillDensity] = useState<number | ''>(20)
  const previousPage = useRef(page)
  const [user, setUser] = useState<Account | null>(null)
  const [accountFeedback, setAccountFeedback] = useState('')
  const sessionRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    sessionRequest.current = controller
    async function restoreSession() {
      try {
        const response = await fetch('/api/auth/session', { signal: controller.signal })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) setUser(result.user)
      } catch {
        if (!controller.signal.aborted) setAccountFeedback('Could not check your sign-in status.')
      }
    }
    void restoreSession()
    return () => controller.abort()
  }, [])

  async function signOut() {
    try {
      const response = await fetch('/api/auth/signout', { method: 'POST', signal: AbortSignal.timeout(15000) })
      if (!response.ok) throw new Error()
      setUser(null)
      setAccountFeedback('You have signed out.')
    } catch {
      setAccountFeedback('Could not confirm sign-out. Please try again.')
    }
  }

  useEffect(() => () => client.close(), [client])

  useEffect(() => {
    if (previousPage.current === page) return

    previousPage.current = page
    const headingId = pageHeadingIds[page]
    document.getElementById(headingId)?.focus()
    window.scrollTo(0, 0)
  }, [page])

  if (page === 'home') {
    return (
      <HomePage
        accountName={user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email : null}
        accountFeedback={accountFeedback}
        onSignOut={signOut}
        onStartDesign={() => {
          setPage('editor')
          if (!client.getView().scene.objects.length) void client.dispatch({ type: 'inspect' })
        }}
        onSignIn={() => setPage('signin')}
        onSignUp={() => setPage('signup')}
      />
    )
  }

  if (page === 'signin' || page === 'signup') {
    return (
      <AccountPage
        key={page}
        mode={page}
        onAuthenticated={(account) => {
          sessionRequest.current?.abort()
          setUser(account)
          setAccountFeedback('You are signed in.')
          setPage('home')
        }}
        onBackToHome={() => setPage('home')}
        onSwitchMode={() => setPage(page === 'signin' ? 'signup' : 'signin')}
      />
    )
  }

  if (page === 'print') {
    return (
      <PrintPreparationPage
        designName={designName}
        scene={view.scene}
        layerHeight={layerHeight}
        infillDensity={infillDensity}
        onLayerHeightChange={setLayerHeight}
        onInfillDensityChange={setInfillDensity}
        onBackToEditor={() => setPage('editor')}
      />
    )
  }

  return (
    <EditorPage
      designId={designId}
      signedIn={user !== null}
      designName={designName}
      onDesignNameChange={setDesignName}
      client={client}
      view={view}
      onBackToHome={() => {
        client.cancel()
        setPage('home')
      }}
      onOpenPrintPreparation={() => setPage('print')}
    />
  )
}

export default App

