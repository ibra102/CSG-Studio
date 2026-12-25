import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import HomePage from './pages/HomePage'
import EditorPage from './pages/EditorPage'
import PrintPreparationPage from './pages/PrintPreparationPage'
import { CadClient } from './cad/client'

type Page = 'home' | 'editor' | 'print'

const pageHeadingIds: Record<Page, string> = {
  home: 'home-title',
  editor: 'editor-title',
  print: 'print-title',
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [client] = useState(() => new CadClient())
  const view = useSyncExternalStore(client.subscribe, client.getView)
  const [layerHeight, setLayerHeight] = useState<number | ''>(0.2)
  const [infillDensity, setInfillDensity] = useState<number | ''>(20)
  const previousPage = useRef(page)

  useEffect(() => () => client.close(), [client])

  useEffect(() => {
    if (previousPage.current === page) return

    previousPage.current = page
    const headingId = pageHeadingIds[page]
    document.getElementById(headingId)?.focus()
    window.scrollTo(0, 0)
  }, [page])

  if (page === 'home') {
    return <HomePage onStartDesign={() => {
      setPage('editor')
      if (!client.getView().scene.objects.length) void client.dispatch({ type: 'inspect' })
    }} />
  }

  if (page === 'print') {
    return (
      <PrintPreparationPage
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

