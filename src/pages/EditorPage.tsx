import { useState } from 'react'

import BoxViewport from '../components/BoxViewport'
import DesignChat from '../components/DesignChat'

type DimensionValue = number | ''

type EditorPageProps = {
  boxWidth: DimensionValue
  boxHeight: DimensionValue
  boxDepth: DimensionValue
  onWidthChange: (value: DimensionValue) => void
  onHeightChange: (value: DimensionValue) => void
  onDepthChange: (value: DimensionValue) => void
  onBackToHome: () => void
  onOpenPrintPreparation: () => void
}

const dimensionInputClassName = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 font-mono text-xl tabular-nums transition-colors hover:border-stone-400 focus:border-lime-700 focus:bg-white aria-invalid:border-red-600'
const workspaceLinkClassName = 'inline-flex min-h-11 items-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 transition-colors hover:border-lime-700 hover:bg-[#edf5e2]'

function getDimensionError(value: DimensionValue, label: string) {
  if (value === '') {
    return `${label} is required. Enter a value greater than zero in millimeters.`
  }

  if (!Number.isFinite(value) || value <= 0) {
    return `${label} must be a number greater than zero in millimeters.`
  }

  return ''
}

function EditorPage({
  boxWidth,
  boxHeight,
  boxDepth,
  onWidthChange,
  onHeightChange,
  onDepthChange,
  onBackToHome,
  onOpenPrintPreparation,
}: EditorPageProps) {
  const [isBoxSelected, setIsBoxSelected] = useState(true)

  const widthError = getDimensionError(boxWidth, 'Width')
  const heightError = getDimensionError(boxHeight, 'Height')
  const depthError = getDimensionError(boxDepth, 'Depth')

  const hasValidDimensions =
    boxWidth !== '' && boxHeight !== '' && boxDepth !== '' &&
    Number.isFinite(boxWidth) && Number.isFinite(boxHeight) && Number.isFinite(boxDepth) &&
    boxWidth > 0 && boxHeight > 0 && boxDepth > 0

  const modelDescription = hasValidDimensions
    ? `Box 01 is a rectangular box. Width: ${boxWidth} millimeters. Height: ${boxHeight} millimeters. Depth: ${boxDepth} millimeters.`
    : [widthError, heightError, depthError].filter((error) => error !== '').join(' ')

  return (
    <div className="min-h-screen bg-[#eef0e9]">
      <a href="#editor-main" className="sr-only z-50 rounded-lg bg-white px-4 py-3 text-stone-900 focus:not-sr-only focus:fixed focus:top-4 focus:left-4">
        Skip to workspace
      </a>
      <header className="border-b border-stone-200 bg-[#f7f7f2]">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#17221c] text-[#c8f17b]">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-6 w-6">
                <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z M4 7.5l8 4.5 8-4.5 M12 12v9" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </span>
            <p className="text-lg font-semibold tracking-tight">CSG Studio<span className="text-lime-700">.</span></p>
            <span className="ml-4 hidden border-l border-stone-300 pl-5 text-sm text-stone-600 sm:block">Design workspace</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 transition-colors hover:border-stone-500 hover:bg-white"
            >
              <span aria-hidden="true">←</span>Back to home
            </button>
            <button
              type="button"
              onClick={onOpenPrintPreparation}
              disabled={!hasValidDimensions}
              aria-describedby="print-preparation-help"
              className="inline-flex items-center gap-3 rounded-xl bg-[#17221c] px-4 py-2.5 text-sm font-semibold text-white transition-colors enabled:hover:bg-stone-700 disabled:opacity-50"
            >
              Print preparation <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </header>

      <main id="editor-main" tabIndex={-1} className="mx-auto max-w-[1600px] px-5 py-7 sm:px-8 sm:py-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="mb-2 font-mono text-[10px] tracking-[0.2em] text-stone-600 uppercase">Workspace / Box primitive</p>
            <h1 id="editor-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">Untitled model</h1>
            <p id="print-preparation-help" className="mt-2 text-sm text-stone-600">
              {hasValidDimensions
                ? 'Adjust your dimensions, then explore print preparation.'
                : 'Enter three positive dimensions to open print preparation.'}
            </p>
          </div>
          <p className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white/60 px-3 py-1.5 text-xs font-medium text-stone-600">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-lime-700" />Dimensions in millimeters
          </p>
        </div>

        <nav aria-label="Workspace sections" className="mb-5 flex flex-wrap items-center gap-3">
          <p className="text-xs font-medium text-stone-600">Jump to</p>
          <ul className="flex flex-wrap gap-2">
            <li><a href="#models-title" className={workspaceLinkClassName}>Models</a></li>
            <li><a href="#model-preview-title" className={workspaceLinkClassName}>3D viewport</a></li>
            <li><a href="#properties-title" className={workspaceLinkClassName}>Properties</a></li>
            <li><a href="#design-chat-title" className={workspaceLinkClassName}>Design chat</a></li>
          </ul>
        </nav>

        <div className="grid items-start gap-5 xl:grid-cols-[200px_minmax(0,1fr)_280px] 2xl:grid-cols-[220px_minmax(0,1fr)_300px]">
          <section aria-labelledby="models-title" className="min-w-0 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_4px_20px_-16px_rgba(23,34,28,0.3)]">
            <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-4">
              <h2 id="models-title" tabIndex={-1} className="text-sm font-semibold">Models</h2>
              <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs text-stone-600">01</span>
            </div>
            <ul className="p-3">
              <li>
                <button
                  type="button"
                  aria-pressed={isBoxSelected}
                  aria-controls="model-properties"
                  onClick={() => setIsBoxSelected((previousSelection) => !previousSelection)}
                  className="group w-full rounded-xl border border-stone-200 p-3 text-left transition-colors hover:bg-stone-50 aria-pressed:border-lime-700/40 aria-pressed:bg-[#edf5e2] aria-pressed:text-lime-950"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 group-aria-pressed:border-lime-700/20 group-aria-pressed:text-lime-800">
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-5 w-5">
                        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z M4 7.5l8 4.5 8-4.5 M12 12v9" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">Box 01</span>
                      <span className="mt-0.5 block text-[11px] text-stone-600">Box primitive</span>
                    </span>
                  </span>
                  <span aria-hidden="true" className="mt-3 flex items-center gap-1.5 border-t border-stone-200/70 pt-2 text-[11px] font-medium text-stone-600">
                    <span className={`h-1.5 w-1.5 rounded-full ${isBoxSelected ? 'bg-lime-700' : 'bg-stone-400'}`} />
                    {isBoxSelected ? 'Selected' : 'Click to select'}
                  </span>
                </button>
              </li>
            </ul>
            <div className="border-t border-stone-100 px-5 py-4">
              <p className="text-xs leading-relaxed text-stone-600">Select your model here. Fine-tune its dimensions in Properties.</p>
            </div>
          </section>

          <section aria-labelledby="model-preview-title" className="min-w-0 overflow-hidden rounded-2xl border border-[#26382c] bg-[#17221c] text-stone-100 shadow-[0_12px_40px_-24px_rgba(23,34,28,0.6)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#c8f17b]" />
                <h2 id="model-preview-title" tabIndex={-1} className="text-sm font-medium">3D viewport</h2>
              </div>
              <span className="rounded-md border border-white/15 px-2 py-1 font-mono text-[10px] tracking-wider text-stone-300">Perspective / mm</span>
            </div>
            <div className="px-4 pt-2 pb-5 sm:px-5">
              {hasValidDimensions ? (
                <BoxViewport boxWidth={boxWidth} boxHeight={boxHeight} boxDepth={boxDepth} />
              ) : (
                <div className="my-3 flex h-[320px] items-center justify-center rounded-xl border border-dashed border-white/20 px-5 sm:h-[420px] xl:h-[440px] 2xl:h-[500px]">
                  <p className="max-w-xs text-center text-sm leading-relaxed text-stone-300">Enter three positive dimensions to see your box.</p>
                </div>
              )}
              <p className="mt-4 text-xs leading-relaxed text-stone-300">
                Drag to orbit · Scroll to zoom · Tab to use camera buttons.
                <span className="mt-1 block text-stone-400">Dimension changes refit the box and keep your viewing angle.</span>
              </p>
            </div>
            <div className="border-t border-white/10 bg-[#1d2c22] px-5 py-4">
              <h3 className="sr-only">Model summary</h3>
              <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
                <div>
                  <dt className="mb-1 text-stone-400">Shape</dt>
                  <dd className="font-medium text-stone-100">Box</dd>
                </div>
                <div>
                  <dt className="mb-1 text-stone-400">Width</dt>
                  <dd className="break-all font-mono text-[#d7f6ab]">{boxWidth === '' ? 'Not set' : `${boxWidth} mm`}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-stone-400">Height</dt>
                  <dd className="break-all font-mono text-[#d7f6ab]">{boxHeight === '' ? 'Not set' : `${boxHeight} mm`}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-stone-400">Depth</dt>
                  <dd className="break-all font-mono text-[#d7f6ab]">{boxDepth === '' ? 'Not set' : `${boxDepth} mm`}</dd>
                </div>
              </dl>
            </div>
          </section>

          <section id="model-properties" aria-labelledby="properties-title" className="min-w-0 rounded-2xl border border-stone-200 bg-white shadow-[0_4px_20px_-16px_rgba(23,34,28,0.3)]">
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
              <h2 id="properties-title" tabIndex={-1} className="text-sm font-semibold">Properties</h2>
              <span className="rounded-md bg-stone-100 px-2 py-1 font-mono text-[10px] text-stone-600">Box 01</span>
            </div>
            <div className="p-5">
              <p role="status" aria-atomic="true" className="mb-6 text-xs leading-relaxed text-stone-600">
                {isBoxSelected
                  ? 'Editing Box 01. Changes apply immediately.'
                  : 'Select Box 01 in the Models panel to edit its properties.'}
              </p>
              <fieldset disabled={!isBoxSelected} className="min-w-0 disabled:opacity-50">
                <legend className="mb-2 font-mono text-[10px] tracking-[0.16em] text-stone-600 uppercase">Box dimensions</legend>
                <p id="dimension-help" className="mb-5 text-xs leading-relaxed text-stone-600">All dimensions are required. Enter positive values in millimeters.</p>

                <div className="grid gap-5 sm:grid-cols-3 xl:grid-cols-1">
                  <div>
                    <label htmlFor="box-width" className="mb-2 flex items-center gap-2 text-sm font-medium">
                      <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded bg-red-50 font-mono text-[10px] text-red-700">X</span>
                      Width (mm)
                    </label>
                    <input
                      id="box-width"
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={boxWidth}
                      aria-describedby={widthError ? 'dimension-help box-width-error' : 'dimension-help'}
                      aria-invalid={widthError !== ''}
                      className={dimensionInputClassName}
                      onChange={(event) => {
                        const value = event.target.value
                        onWidthChange(value === '' ? '' : Number(value))
                      }}
                    />
                    {widthError && (
                      <p id="box-width-error" className="mt-2 text-xs leading-relaxed text-red-700">{widthError}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="box-height" className="mb-2 flex items-center gap-2 text-sm font-medium">
                      <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded bg-green-50 font-mono text-[10px] text-green-700">Y</span>
                      Height (mm)
                    </label>
                    <input
                      id="box-height"
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={boxHeight}
                      aria-describedby={heightError ? 'dimension-help box-height-error' : 'dimension-help'}
                      aria-invalid={heightError !== ''}
                      className={dimensionInputClassName}
                      onChange={(event) => {
                        const value = event.target.value
                        onHeightChange(value === '' ? '' : Number(value))
                      }}
                    />
                    {heightError && (
                      <p id="box-height-error" className="mt-2 text-xs leading-relaxed text-red-700">{heightError}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="box-depth" className="mb-2 flex items-center gap-2 text-sm font-medium">
                      <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded bg-blue-50 font-mono text-[10px] text-blue-700">Z</span>
                      Depth (mm)
                    </label>
                    <input
                      id="box-depth"
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={boxDepth}
                      aria-describedby={depthError ? 'dimension-help box-depth-error' : 'dimension-help'}
                      aria-invalid={depthError !== ''}
                      className={dimensionInputClassName}
                      onChange={(event) => {
                        const value = event.target.value
                        onDepthChange(value === '' ? '' : Number(value))
                      }}
                    />
                    {depthError && (
                      <p id="box-depth-error" className="mt-2 text-xs leading-relaxed text-red-700">{depthError}</p>
                    )}
                  </div>
                </div>
              </fieldset>

              <div className="mt-6 rounded-xl border border-lime-700/15 bg-[#edf5e2] p-4">
                <h3 className="mb-2 font-mono text-[10px] tracking-wider text-lime-900 uppercase">Model description</h3>
                <p role="status" aria-atomic="true" className="break-words text-sm font-medium leading-relaxed text-stone-800">
                  {modelDescription}
                </p>
              </div>
              <p className="mt-5 border-t border-stone-100 pt-4 text-[11px] leading-relaxed text-stone-600">
                Width measures side to side, height measures bottom to top, and depth
                measures front to back.
              </p>
            </div>
          </section>
        </div>
        <DesignChat modelDescription={modelDescription} onWidthChange={isBoxSelected ? onWidthChange : undefined} />
      </main>
    </div>
  )
}

export default EditorPage
