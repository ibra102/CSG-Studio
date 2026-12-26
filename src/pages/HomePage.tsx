import ModelPreview from '../components/ModelPreview'

type HomePageProps = {
  accountName: string | null
  accountFeedback: string
  onSignOut: () => void
  onStartDesign: () => void
  onSignIn: () => void
  onSignUp: () => void
}

function ArrowIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M 5 12 H 19 M 12 5 L 19 12 L 12 19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function FeatureIcon({ kind }: { kind: 'model' | 'chat' | 'print' }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="h-7 w-7">
      {kind === 'model' && (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
          <path d="M 16 3 L 28 10 V 23 L 16 30 L 4 23 V 10 Z M 4 10 L 16 17 L 28 10 M 16 17 V 30" />
          <path d="M 10 7 L 22 14" />
        </g>
      )}
      {kind === 'chat' && (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 7 5 H 25 A 3 3 0 0 1 28 8 V 21 A 3 3 0 0 1 25 24 H 13 L 5 29 V 24 A 3 3 0 0 1 3 21 V 8 A 3 3 0 0 1 7 5 Z" />
          <path d="M 9 12 H 22 M 9 17 H 17" />
        </g>
      )}
      {kind === 'print' && (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
          <path d="M 16 3 L 29 10 L 16 17 L 3 10 Z M 3 16 L 16 23 L 29 16 M 3 22 L 16 29 L 29 22" />
        </g>
      )}
    </svg>
  )
}

const workflowSteps = [
  { number: '01', title: 'Find your starting shape.', description: 'Begin with a box, cylinder, or sphere. Set precise dimensions and build from there.' },
  { number: '02', title: 'Make it your own.', description: 'Combine shapes, cut openings, and refine the details visually or through conversation.' },
  { number: '03', title: 'Bring it into the world.', description: 'Slice your model, inspect its layers, and export G-code ready for the next step.' },
]

function HomePage({ accountName, accountFeedback, onSignOut, onStartDesign, onSignIn, onSignUp }: HomePageProps) {
  return (
    <div>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-white focus:p-4 focus:text-stone-950">
        Skip to content
      </a>

      <header className="border-b border-stone-200/80">
        <div className="mx-auto grid max-w-7xl grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-8 lg:grid-cols-[auto_1fr_auto_auto] lg:gap-x-6 lg:px-10">
          <a href="#main-content" aria-label="CSG Studio home" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#17221c] text-[#c8f17b]">
              <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" aria-hidden="true">
                <path d="M 12 2 L 21 7 V 17 L 12 22 L 3 17 V 7 Z M 3 7 L 12 12 L 21 7 M 12 12 V 22" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
            </span>
            CSG Studio<span className="-ml-2 text-lime-700">.</span>
          </a>

          <nav aria-label="Main navigation" className="col-span-2 row-start-2 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-stone-200 pt-3 text-sm font-medium text-stone-600 sm:col-span-1 sm:border-0 sm:pt-0 lg:col-start-2 lg:row-start-1 lg:justify-self-center">
            <a href="#features" className="hover:text-stone-950">The workspace</a>
            <a href="#workflow" className="hover:text-stone-950">How it works</a>
            <a href="#accessibility" className="hover:text-stone-950">Accessibility</a>
          </nav>

          <button type="button" onClick={onStartDesign} className="col-span-2 flex items-center justify-center gap-3 rounded-xl bg-[#17221c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-700 sm:col-span-1 sm:col-start-2 sm:row-start-2 sm:justify-self-end lg:col-start-3 lg:row-start-1">
            Open editor <ArrowIcon />
          </button>
          <div role="group" aria-label="Account" className="col-start-2 row-start-1 flex min-w-0 max-w-full items-center justify-self-end gap-3 lg:col-start-4 lg:border-l lg:border-stone-300 lg:pl-6">
            {accountName ? (
              <>
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#e4ebda] text-sm font-bold text-lime-900">
                  {Array.from(accountName)[0]?.toLocaleUpperCase()}
                </span>
                <div className="min-w-0">
                  <bdi title={accountName} className="block max-w-44 truncate text-sm font-semibold leading-tight text-[#17221c]">{accountName}</bdi>
                  <button type="button" onClick={onSignOut} className="min-h-6 text-xs text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-lime-900">Sign out</button>
                </div>
              </>
            ) : (
              <>
                <button type="button" onClick={onSignIn} className="text-sm font-semibold text-stone-700 hover:underline">Sign in</button>
                <button type="button" onClick={onSignUp} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-lime-900 hover:bg-white">Sign up</button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
          <p role="status" className="mt-4 w-fit rounded-lg border-l-2 border-stone-400 bg-white px-3 py-2 text-sm text-stone-700 empty:sr-only">{accountFeedback}</p>
        </div>
        <section aria-labelledby="home-title" className="mx-auto grid max-w-7xl items-center gap-12 px-5 pt-12 pb-16 sm:px-8 sm:pt-16 lg:grid-cols-[1fr_1.05fr] lg:gap-12 lg:px-10 lg:pt-20 lg:pb-24">
          <div>
            <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-stone-300 px-3 py-1.5 font-mono text-[10px] tracking-wider text-stone-600 uppercase">
              <span className="h-1.5 w-1.5 rounded-full bg-lime-700" aria-hidden="true" />
              A new way to create in 3D
            </p>
            <h1 id="home-title" tabIndex={-1} className="max-w-xl text-[3.5rem] leading-[0.98] font-bold tracking-[-0.065em] text-[#17221c] sm:text-7xl xl:text-[5.5rem]">
              Good ideas.<br />
              <span className="text-lime-800">New<br />dimensions.</span>
            </h1>
            <p className="mt-7 max-w-md text-base leading-relaxed text-stone-600 sm:text-lg">
              A workspace for turning what you imagine into what you can make.
              Precise shapes, natural conversation, and a path to print.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <button type="button" onClick={onStartDesign} className="flex items-center gap-6 rounded-xl bg-[#17221c] px-6 py-4 text-sm font-semibold text-white hover:bg-stone-700">
                Start creating <ArrowIcon className="h-5 w-5" />
              </button>
              <a href="#workflow" className="flex items-center gap-2 text-sm font-semibold text-stone-700 hover:text-lime-800">
                Discover the idea <span aria-hidden="true">↗</span>
              </a>
            </div>
            <p className="mt-5 text-xs text-stone-600">Early prototype. Built one shape at a time.</p>
          </div>

          <div className="min-w-0">
            <div className="overflow-hidden rounded-[1.75rem] bg-[#17221c] shadow-[0_24px_55px_-30px_rgba(23,34,28,0.5)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
                <span className="flex items-center gap-2.5 font-mono text-[10px] tracking-wider text-stone-200 uppercase">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#c8f17b]" aria-hidden="true" />
                  Mounting block
                </span>
                <span className="rounded-full border border-white/15 px-2.5 py-1 font-mono text-[9px] tracking-wider text-stone-300 uppercase">Concept illustration</span>
              </div>
              <ModelPreview />
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 font-mono text-[10px] tracking-wider text-stone-300 sm:px-6">
                <span>BOX <span className="px-1.5 text-[#c8f17b]">−</span> CYLINDER</span>
                <span>01 / A simple beginning</span>
              </div>
            </div>
            <div className="mt-4 flex items-start gap-3 px-2 sm:px-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e4ebda] text-lime-900" aria-hidden="true">✦</span>
              <div>
                <p className="mb-1 font-mono text-[9px] tracking-wider text-stone-600 uppercase">A future conversation could start with</p>
                <p className="text-sm leading-relaxed text-stone-700">“Make a box with a hole through the top.”</p>
              </div>
            </div>
          </div>
        </section>

        <div className="border-y border-stone-200 bg-[#efefe8]">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-4 px-5 py-6 font-mono text-[10px] tracking-wider text-stone-600 uppercase sm:px-8 md:grid-cols-4 lg:px-10">
            <span className="flex items-center gap-2"><span className="text-lime-700" aria-hidden="true">＋</span> Parametric shapes</span>
            <span className="flex items-center gap-2"><span className="text-lime-700" aria-hidden="true">＋</span> Conversational design</span>
            <span className="flex items-center gap-2"><span className="text-lime-700" aria-hidden="true">＋</span> Accessible interaction</span>
            <span className="flex items-center gap-2"><span className="text-lime-700" aria-hidden="true">＋</span> Print preparation</span>
          </div>
        </div>

        <section id="features" aria-labelledby="features-title" className="mx-auto grid max-w-7xl scroll-mt-8 gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20 lg:px-10 lg:py-24">
          <div>
            <p className="mb-4 font-mono text-[10px] tracking-widest text-lime-800 uppercase">01 / The workspace we’re building</p>
            <h2 id="features-title" className="max-w-md text-4xl leading-[1.1] font-bold tracking-[-0.045em] sm:text-5xl">One idea.<br />Many ways<br />to shape it.</h2>
            <p className="mt-6 max-w-sm text-sm leading-relaxed text-stone-600">Three connected tools are planned to bring modeling, conversation, and print preparation into the same place.</p>
            <a href="#accessibility" className="mt-7 inline-flex items-center gap-3 border-b border-stone-400 pb-1 text-sm font-semibold text-stone-800 hover:text-lime-800">
              Made with access in mind <ArrowIcon />
            </a>
          </div>

          <div className="divide-y divide-stone-200 border-y border-stone-200">
            <article className="flex gap-5 py-7 sm:gap-7">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#e6eddc] text-lime-900"><FeatureIcon kind="model" /></span>
              <div>
                <p className="mb-2 font-mono text-[9px] tracking-wider text-stone-600 uppercase">CSG modeling / Planned</p>
                <h3 className="text-xl font-semibold tracking-tight">Simple shapes. Your possibilities.</h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-stone-600">Boxes, cylinders, and spheres are the starting point. Combine, subtract, or intersect them to make a model that’s yours.</p>
              </div>
            </article>
            <article className="flex gap-5 py-7 sm:gap-7">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#eae8df] text-stone-700"><FeatureIcon kind="chat" /></span>
              <div>
                <p className="mb-2 font-mono text-[9px] tracking-wider text-stone-600 uppercase">AI-assisted design / Planned</p>
                <h3 className="text-xl font-semibold tracking-tight">Describe it. Develop it.</h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-stone-600">Natural-language requests will help create and refine your model, with scene narration to explain what changed.</p>
              </div>
            </article>
            <article className="flex gap-5 py-7 sm:gap-7">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#e2e9e5] text-[#345844]"><FeatureIcon kind="print" /></span>
              <div>
                <p className="mb-2 font-mono text-[9px] tracking-wider text-stone-600 uppercase">Integrated slicing / Planned</p>
                <h3 className="text-xl font-semibold tracking-tight">An easier path to print.</h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-stone-600">An open-source slicer will prepare layers and toolpaths, with layer inspection and G-code export in your workspace.</p>
              </div>
            </article>
          </div>
        </section>

        <section id="workflow" aria-labelledby="workflow-title" className="scroll-mt-8 bg-[#efefe8]">
          <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20 lg:px-10">
            <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
              <div>
                <p className="mb-4 font-mono text-[10px] tracking-widest text-lime-800 uppercase">02 / From idea to object</p>
                <h2 id="workflow-title" className="text-4xl leading-[1.1] font-bold tracking-[-0.045em] sm:text-5xl">A little less friction.<br />A lot more making.</h2>
              </div>
              <p className="max-w-xs text-sm leading-relaxed text-stone-600">The intended design-to-print journey. Advanced tools are still in development.</p>
            </div>
            <ol className="grid gap-9 md:grid-cols-3 md:gap-8">
              {workflowSteps.map((step) => (
                <li key={step.number} className="border-t border-stone-300 pt-6">
                  <div className="mb-8 flex items-center justify-between">
                    <span className="text-5xl font-light tracking-[-0.06em] text-[#65765b]" aria-hidden="true">{step.number}</span>
                    <ArrowIcon className="h-6 w-6 text-stone-600" />
                  </div>
                  <h3 className="mb-3 text-lg font-semibold tracking-tight sm:text-xl">{step.title}</h3>
                  <p className="max-w-sm text-sm leading-relaxed text-stone-600">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="accessibility" aria-labelledby="accessibility-title" className="scroll-mt-8 bg-[#17221c] text-white">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 sm:px-8 sm:py-20 md:grid-cols-2 md:items-center lg:gap-24 lg:px-10 lg:py-24">
            <div>
              <p className="mb-5 font-mono text-[10px] tracking-widest text-[#c8f17b] uppercase">03 / More ways in</p>
              <h2 id="accessibility-title" className="text-4xl leading-[1.08] font-bold tracking-[-0.045em] sm:text-5xl">A creative space.<br /><span className="text-[#c8f17b]">For everyone.</span></h2>
              <p className="mt-6 max-w-md text-sm leading-relaxed text-stone-300">Our goal is a workspace where sighted, blind, and low-vision creators can design through the same conversation.</p>
              <p className="mt-6 inline-flex items-center gap-2 text-xs text-[#d7edbd]"><span className="h-1.5 w-1.5 rounded-full bg-[#c8f17b]" aria-hidden="true" /> Accessibility is a core project goal.</p>
            </div>
            <ul className="divide-y divide-white/15 border-y border-white/15">
              <li className="flex gap-5 py-6">
                <span className="pt-1 font-mono text-sm text-[#c8f17b]" aria-hidden="true">↹</span>
                <div><h3 className="mb-2 text-base font-semibold">Create without a mouse</h3><p className="text-sm leading-relaxed text-stone-300">Keyboard navigation, visible focus, and clearly labeled controls are part of the foundation.</p></div>
              </li>
              <li className="flex gap-5 py-6">
                <span className="pt-1 font-mono text-sm text-[#c8f17b]" aria-hidden="true">Aa</span>
                <div><h3 className="mb-2 text-base font-semibold">Understand every change</h3><p className="text-sm leading-relaxed text-stone-300">Planned narration will describe your model and answer questions about its dimensions and structure.</p></div>
              </li>
              <li className="flex gap-5 py-6">
                <span className="pt-1 font-mono text-sm text-[#c8f17b]" aria-hidden="true">◎</span>
                <div><h3 className="mb-2 text-base font-semibold">Test beyond the screen</h3><p className="text-sm leading-relaxed text-stone-300">Validation with NVDA and VoiceOver is part of the development plan.</p></div>
              </li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="mobile-title" className="mx-auto grid max-w-7xl gap-7 px-5 py-14 sm:px-8 md:grid-cols-[0.9fr_1.1fr] md:items-center lg:px-10 lg:py-16">
          <div className="flex items-center gap-5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-stone-300 text-stone-600" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="h-7 w-7"><rect x="6" y="2" width="12" height="20" rx="2.5" stroke="currentColor" strokeWidth="1.4" /><path d="M 10 18 H 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            </span>
            <div><p className="mb-2 font-mono text-[9px] tracking-widest text-lime-800 uppercase">Beyond the browser / Planned</p><h2 id="mobile-title" className="text-2xl font-semibold tracking-tight">Ideas travel well.</h2></div>
          </div>
          <p className="max-w-xl text-sm leading-relaxed text-stone-600">A companion mobile app is planned for importing, previewing, and sharing STL and OBJ models. Design on the web. Take a closer look wherever you are.</p>
        </section>

        <section aria-labelledby="start-title" className="mx-auto max-w-7xl px-5 pb-16 sm:px-8 lg:px-10 lg:pb-20">
          <div className="flex flex-col items-start justify-between gap-7 rounded-[1.5rem] bg-[#c8f17b] px-6 py-10 md:flex-row md:items-center lg:px-10 lg:py-12">
            <div>
              <p className="mb-3 font-mono text-[10px] tracking-widest text-[#385024] uppercase">Your first shape is a click away</p>
              <h2 id="start-title" className="text-3xl leading-tight font-bold tracking-[-0.045em] sm:text-4xl">Give your idea a starting point.</h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#385024]">Explore the current prototype and start with a simple box.</p>
            </div>
            <button type="button" onClick={onStartDesign} className="flex shrink-0 items-center gap-6 rounded-xl bg-[#17221c] px-6 py-4 text-sm font-semibold text-white hover:bg-stone-700">
              Open the editor <ArrowIcon className="h-5 w-5" />
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-7 text-xs text-stone-600 sm:px-8 lg:px-10">
          <p className="text-sm font-bold tracking-tight text-stone-800">CSG Studio<span className="text-lime-700">.</span></p>
          <p>A graduation project. A more accessible way to create.</p>
          <a href="#main-content" className="font-medium text-stone-600 hover:text-stone-950">Back to top <span aria-hidden="true">↑</span></a>
        </div>
      </footer>
    </div>
  )
}

export default HomePage
