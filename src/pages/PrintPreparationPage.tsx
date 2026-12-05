import BoxViewport from '../components/BoxViewport'

type NumericValue = number | ''

type PrintPreparationPageProps = {
  boxWidth: NumericValue
  boxHeight: NumericValue
  boxDepth: NumericValue
  layerHeight: NumericValue
  infillDensity: NumericValue
  onLayerHeightChange: (value: NumericValue) => void
  onInfillDensityChange: (value: NumericValue) => void
  onBackToEditor: () => void
}

const settingInputClassName = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 font-mono text-xl tabular-nums transition-colors hover:border-stone-400 focus:border-lime-700 focus:bg-white aria-invalid:border-red-600'

function PrintPreparationPage({
  boxWidth,
  boxHeight,
  boxDepth,
  layerHeight,
  infillDensity,
  onLayerHeightChange,
  onInfillDensityChange,
  onBackToEditor,
}: PrintPreparationPageProps) {
  const hasValidDimensions =
    boxWidth !== '' && boxHeight !== '' && boxDepth !== '' &&
    Number.isFinite(boxWidth) && Number.isFinite(boxHeight) && Number.isFinite(boxDepth) &&
    boxWidth > 0 && boxHeight > 0 && boxDepth > 0

  const hasValidLayerHeight = layerHeight !== '' && Number.isFinite(layerHeight) && layerHeight > 0
  const hasValidInfillDensity =
    infillDensity !== '' && Number.isFinite(infillDensity) && infillDensity >= 0 && infillDensity <= 100

  const settingsSummary = hasValidLayerHeight && hasValidInfillDensity
    ? `Draft settings: ${layerHeight} mm layer height, ${infillDensity}% infill. Slicer not connected.`
    : 'Enter a positive layer height and an infill density between 0 and 100%.'

  return (
    <div className="min-h-screen bg-[#eef0e9]">
      <a href="#print-main" className="sr-only z-50 rounded-lg bg-white px-4 py-3 text-stone-900 focus:not-sr-only focus:fixed focus:top-4 focus:left-4">
        Skip to print preparation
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
            <span className="ml-4 hidden border-l border-stone-300 pl-5 text-sm text-stone-600 sm:block">Print workspace</span>
          </div>
          <button type="button" onClick={onBackToEditor} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 transition-colors hover:border-stone-500 hover:bg-white">
            <span aria-hidden="true">←</span>Back to editor
          </button>
        </div>
      </header>

      <main id="print-main" tabIndex={-1} className="mx-auto max-w-[1600px] px-5 py-7 sm:px-8 sm:py-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="mb-2 font-mono text-[10px] tracking-[0.2em] text-stone-600 uppercase">Workspace / Print preparation</p>
            <h1 id="print-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">From shape to print.</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-600">Review your model and explore draft settings for the next stage.</p>
          </div>
          <p className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white/60 px-3 py-1.5 text-xs font-medium text-stone-600">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-stone-500" />UI preview · Slicer not connected
          </p>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-labelledby="print-model-title" className="min-w-0 overflow-hidden rounded-2xl border border-[#26382c] bg-[#17221c] text-stone-100">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#c8f17b]" />
                <h2 id="print-model-title" className="text-sm font-medium">Model preview</h2>
              </div>
              <span className="rounded-md border border-white/15 px-2 py-1 font-mono text-[10px] text-stone-300">Box 01 / mm</span>
            </div>
            <div className="px-4 pt-2 pb-5 sm:px-5">
              {hasValidDimensions ? (
                <BoxViewport boxWidth={boxWidth} boxHeight={boxHeight} boxDepth={boxDepth} />
              ) : (
                <div className="flex h-[320px] items-center justify-center px-5 sm:h-[420px] xl:h-[440px] 2xl:h-[500px]">
                  <p className="max-w-xs text-center text-sm leading-relaxed text-stone-300">Return to the editor and enter three positive dimensions to preview your model.</p>
                </div>
              )}
              <p className="mt-4 text-xs leading-relaxed text-stone-300">Drag to orbit, scroll to zoom, or use the camera buttons. Change model dimensions in the editor.</p>
            </div>
            <div className="border-t border-white/10 bg-[#1d2c22] px-5 py-4">
              <h3 className="sr-only">Model dimensions</h3>
              <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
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

          <section aria-labelledby="print-settings-title" className="min-w-0 rounded-2xl border border-stone-200 bg-white">
            <div className="border-b border-stone-100 px-5 py-4">
              <h2 id="print-settings-title" className="text-sm font-semibold">Print settings</h2>
            </div>
            <div className="p-5">
              <fieldset className="min-w-0">
                <legend className="mb-2 font-mono text-[10px] tracking-[0.16em] text-stone-600 uppercase">Draft parameters</legend>
                <p className="mb-6 text-xs leading-relaxed text-stone-600">These are example values for the interface. Printer profiles will be added with slicer integration.</p>
                <div className="space-y-5">
                  <div>
                    <label htmlFor="print-layer-height" className="mb-2 block text-sm font-medium">Layer height (mm)</label>
                    <input
                      id="print-layer-height"
                      type="number"
                      min="0"
                      step="any"
                      value={layerHeight}
                      aria-describedby="layer-height-help"
                      aria-invalid={!hasValidLayerHeight}
                      className={settingInputClassName}
                      onChange={(event) => {
                        const value = event.target.value
                        onLayerHeightChange(value === '' ? '' : Number(value))
                      }}
                    />
                    <p id="layer-height-help" className="mt-2 text-xs leading-relaxed text-stone-600">The height of each printed layer. Enter a value greater than zero.</p>
                  </div>
                  <div>
                    <label htmlFor="print-infill-density" className="mb-2 block text-sm font-medium">Infill density (%)</label>
                    <input
                      id="print-infill-density"
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={infillDensity}
                      aria-describedby="infill-density-help"
                      aria-invalid={!hasValidInfillDensity}
                      className={settingInputClassName}
                      onChange={(event) => {
                        const value = event.target.value
                        onInfillDensityChange(value === '' ? '' : Number(value))
                      }}
                    />
                    <p id="infill-density-help" className="mt-2 text-xs leading-relaxed text-stone-600">The amount of internal fill. Enter a percentage from 0 to 100.</p>
                  </div>
                </div>
              </fieldset>

              <div className="mt-6 rounded-xl border border-lime-700/15 bg-[#edf5e2] p-4">
                <p className="mb-2 font-mono text-[10px] tracking-wider text-lime-900 uppercase">Settings summary</p>
                <p role="status" aria-atomic="true" className="break-words text-sm font-medium leading-relaxed text-stone-800">{settingsSummary}</p>
              </div>
              <button type="button" disabled aria-describedby="slicer-help" className="mt-5 min-h-11 w-full rounded-xl bg-[#17221c] px-5 py-3 text-sm font-semibold text-white opacity-50">Slice model</button>
              <p id="slicer-help" className="mt-3 text-xs leading-relaxed text-stone-600">Slicing will generate layers and toolpaths after the slicer is connected.</p>
            </div>
          </section>
        </div>

        <section aria-labelledby="layer-preview-title" className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="mb-2 font-mono text-[10px] tracking-widest text-lime-900 uppercase">The next stage / Planned</p>
              <h2 id="layer-preview-title" className="text-xl font-semibold tracking-tight">Layer preview &amp; G-code</h2>
            </div>
            <button type="button" disabled aria-describedby="layer-preview-help" className="min-h-11 rounded-xl border border-stone-300 px-5 py-3 text-sm font-medium text-stone-600 opacity-50">Export G-code</button>
          </div>
          <div className="mt-5 flex flex-col items-start gap-4 rounded-xl border border-dashed border-stone-300 bg-stone-50 p-5 sm:flex-row sm:items-center">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#e4ebda] text-lime-900">
              <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="h-7 w-7">
                <path d="M16 3 29 10 16 17 3 10 16 3Z M3 16l13 7 13-7 M3 22l13 7 13-7" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <h3 className="text-sm font-semibold">Waiting for slice data</h3>
              <p id="layer-preview-help" className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-600">Once slicing is available, you’ll inspect your model layer by layer and export its G-code here.</p>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

export default PrintPreparationPage
