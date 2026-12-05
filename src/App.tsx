import { useEffect, useRef, useState } from 'react'

import HomePage from './pages/HomePage'
import EditorPage from './pages/EditorPage'
import PrintPreparationPage from './pages/PrintPreparationPage'

type Page = 'home' | 'editor' | 'print'

const pageHeadingIds: Record<Page, string> = {
  home: 'home-title',
  editor: 'editor-title',
  print: 'print-title',
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [boxWidth, setBoxWidth] = useState<number | ''>(50)
  const [boxHeight, setBoxHeight] = useState<number | ''>(30)
  const [boxDepth, setBoxDepth] = useState<number | ''>(20)
  const [layerHeight, setLayerHeight] = useState<number | ''>(0.2)
  const [infillDensity, setInfillDensity] = useState<number | ''>(20)
  const previousPage = useRef(page)

  useEffect(() => {
    if (previousPage.current === page) return

    previousPage.current = page
    const headingId = pageHeadingIds[page]
    document.getElementById(headingId)?.focus()
    window.scrollTo(0, 0)
  }, [page])

  if (page === 'home') {
    return <HomePage onStartDesign={() => setPage('editor')} />
  }

  if (page === 'print') {
    return (
      <PrintPreparationPage
        boxWidth={boxWidth}
        boxHeight={boxHeight}
        boxDepth={boxDepth}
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
      boxWidth={boxWidth}
      boxHeight={boxHeight}
      boxDepth={boxDepth}
      onWidthChange={setBoxWidth}
      onHeightChange={setBoxHeight}
      onDepthChange={setBoxDepth}
      onBackToHome={() => setPage('home')}
      onOpenPrintPreparation={() => setPage('print')}
    />
  )
}

export default App

