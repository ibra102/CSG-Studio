import type { CadClient, CadView } from "../cad/client.ts";
import { demos } from "../cad/demos.ts";
import type { CadCommand, DemoId, ObjectId } from "../cad/types.ts";
import { buttonClass, CreateModel, ModelProperties, primaryClass } from "../components/CadControls.tsx";
import DesignChat from "../components/DesignChat.tsx";
import SceneViewport from "../components/SceneViewport.tsx";

type EditorPageProps = {
  client: CadClient;
  view: CadView;
  onBackToHome: () => void;
  onOpenPrintPreparation: () => void;
};

const panel = "min-w-0 rounded-2xl border border-stone-200 bg-white shadow-[0_4px_20px_-16px_rgba(23,34,28,0.3)]";
const heading = "border-b border-stone-200 px-4 py-3 text-sm font-semibold";

function EditorPage({ client, view, onBackToHome, onOpenPrintPreparation }: EditorPageProps) {
  const { scene, busy, notice } = view;
  const [a, b] = scene.selection.map(id => scene.objects.find(model => model.id === id));
  const active = b ?? a;
  const send = (command: CadCommand) => { void client.dispatch(command); };
  const ready = scene.objects.some(model => model.visible && model.preview.kind === "ready");

  async function handleBoxRequest(width?: number) {
    const current = client.getView();
    if (current.busy || current.scene !== scene) return "The scene changed. Please send your request again.";
    if (scene.selection.length !== 1 || !active || active.preview.kind !== "ready" ||
        (active.kind !== "cuboid" && active.kind !== "cube")) {
      return "Select a single box or cube in Models and send your request again.";
    }

    const { min, max } = active.preview.bounds;
    const currentWidth = max[0] - min[0];
    if (width === undefined) {
      return `${active.name} bounding box in millimeters. Width: ${currentWidth}. Height: ${max[1] - min[1]}. Depth: ${max[2] - min[2]}.`;
    }

    // The engine scales by a factor along X, while the chat requests an absolute width.
    const result = await client.dispatch({ type: "scale", id: active.id, factors: [width / currentWidth, 1, 1] });
    return result.ok ? `${active.name} width set to ${width} millimeters.` : result.message;
  }

  function toggle(id: ObjectId) {
    const selection = scene.selection;
    send({ type: "select", ids: selection.includes(id) ? selection.filter(item => item !== id) : [...selection.slice(-1), id] });
  }

  async function showDemo(demo: DemoId) {
    const prepared = await client.dispatch({ type: "demo", demo });
    if (demo !== "failure" || !prepared.ok || client.getView().scene !== prepared.scene) return;
    const [first, second] = prepared.scene.selection;
    if (first && second) await client.dispatch({ type: "boolean", operation: "union", a: first, b: second });
  }

  return (
    <div className="min-h-screen bg-[#eef0e9]">
      <a href="#editor-main" className="sr-only z-50 rounded-lg bg-white px-4 py-3 text-stone-900 focus:not-sr-only focus:fixed focus:top-4 focus:left-4">Skip to workspace</a>
      <header className="border-b border-stone-200 bg-[#f7f7f2]">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#17221c] text-[#c8f17b]">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-6 w-6">
                <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z M4 7.5l8 4.5 8-4.5 M12 12v9" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </span>
            <p className="text-lg font-semibold tracking-tight">CSG Studio<span className="text-lime-700">.</span></p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={onBackToHome}>← Back to home</button>
            <button type="button" className={primaryClass} disabled={busy || !ready} onClick={onOpenPrintPreparation}>Print preparation →</button>
          </div>
        </div>
      </header>
      <main id="editor-main" tabIndex={-1} className="mx-auto max-w-[1600px] px-5 py-7 sm:px-8 sm:py-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 id="editor-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">Untitled model</h1>
            <p className="mt-1 text-sm text-stone-600">Dimensions in millimeters</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={!scene.canUndo} onClick={() => send({ type: "undo" })}>Undo</button>
            <button type="button" className={buttonClass} disabled={!scene.canRedo} onClick={() => send({ type: "redo" })}>Redo</button>
          </div>
        </div>
        <nav aria-label="Workspace sections" className="mb-4 flex flex-wrap gap-2">
          <a href="#models-title" className={buttonClass}>Models</a>
          <a href="#model-preview-title" className={buttonClass}>3D viewport</a>
          <a href="#properties-title" className={buttonClass}>Properties</a>
          <a href="#demo-title" className={buttonClass}>Demonstrations</a>
          <a href="#design-chat-title" className={buttonClass}>Design chat</a>
        </nav>
        {busy && <div className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-lime-700/30 bg-[#edf5e2] p-3">
          <p role="status" className="text-sm font-medium text-stone-800">Processing geometry…</p>
          <button type="button" className={buttonClass} onClick={() => client.cancel()}>Cancel operation</button>
        </div>}
        {notice && !notice.ok && <div role={notice.code === "CANCELLED" ? "status" : "alert"}
          className="mb-4 rounded-xl border border-stone-300 bg-white p-3 text-sm text-stone-800">
          <p>{notice.message}</p>
        </div>}
        {notice?.ok && notice.message && <p role="status" className="mb-4 text-sm text-stone-700">{notice.message}</p>}

        <div className="grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_285px]">
          <section aria-labelledby="models-title" className={panel}>
            <h2 id="models-title" tabIndex={-1} className={heading}>Models</h2>
            {scene.objects.length === 0 ? <p className="p-4 text-sm text-stone-600">Create a primitive to start.</p> : (
              <ul className="max-h-72 space-y-2 overflow-auto p-3">
                {scene.objects.map(model => {
                  const position = scene.selection.indexOf(model.id);
                  return <li key={model.id}>
                    <button type="button" disabled={busy} aria-pressed={position >= 0} onClick={() => toggle(model.id)}
                      className="flex w-full items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-left hover:bg-stone-50 aria-pressed:border-lime-700/50 aria-pressed:bg-[#edf5e2] disabled:opacity-60">
                      {position >= 0 && <span className="rounded bg-[#17221c] px-1.5 py-0.5 text-xs text-white">{position === 0 ? "A" : "B"}</span>}
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-medium">{model.name}</span>
                        <span className="block text-xs text-stone-600">
                          {model.triangles === 0 ? "Empty result" : `${model.triangles} triangles`}{model.visible ? "" : " · Hidden"}
                        </span>
                      </span>
                    </button>
                  </li>;
                })}
              </ul>
            )}
            <CreateModel send={send} busy={busy} />
          </section>

          <section aria-labelledby="model-preview-title" className="min-w-0 overflow-hidden rounded-2xl border border-[#26382c] bg-[#17221c] text-stone-100">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <h2 id="model-preview-title" tabIndex={-1} className="text-sm font-medium">3D viewport</h2>
              <span className="text-xs text-stone-300">Perspective</span>
            </div>
            <div className="px-4 pb-4 pt-2 sm:px-5"><SceneViewport snapshot={scene} /></div>
            <div className="border-t border-white/10 bg-[#1d2c22] px-5 py-3 text-xs text-stone-200">
              {active ? `${active.name} · ${active.triangles} triangles · ${Number(active.volume.toPrecision(6))} mm³` : "Select a model to see its measurements."}
            </div>
          </section>

          <div className="grid gap-5 lg:col-span-2 lg:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
            <section aria-labelledby="boolean-title" className={panel}>
              <h2 id="boolean-title" className={heading}>Boolean operations</h2>
              <div className="space-y-3 p-4">
                <dl className="space-y-2 text-sm">
                  <div><dt className="inline font-semibold">A</dt> <dd className="inline break-words">{a?.name ?? "Select first model"}</dd></div>
                  <div><dt className="inline font-semibold">B</dt> <dd className="inline break-words">{b?.name ?? "Select second model"}</dd></div>
                </dl>
                <button type="button" disabled={busy || !b} className={buttonClass}
                  onClick={() => send({ type: "select", ids: [...scene.selection].reverse() })}>Swap operands</button>
                <div className="flex flex-wrap gap-2">
                  {(["union", "intersection", "difference"] as const).map(operation => (
                    <button type="button" className={primaryClass} disabled={busy || !a || !b} key={operation}
                      onClick={() => { if (a && b) send({ type: "boolean", operation, a: a.id, b: b.id }); }}>
                      {operation === "difference" ? "Difference A − B" : operation[0].toUpperCase() + operation.slice(1)}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-stone-600">A successful operation hides both operands and selects the result.</p>
              </div>
            </section>
            <section aria-labelledby="properties-title" className={panel}>
              <h2 id="properties-title" tabIndex={-1} className={heading}>Properties</h2>
              <div className="p-4">
                {active ? <ModelProperties key={active.id} model={active} send={send} busy={busy} />
                  : <p className="text-sm text-stone-600">Select a model to edit its properties.</p>}
              </div>
            </section>
          </div>
        </div>
        <section aria-labelledby="demo-title" className={`${panel} mt-5`}>
          <h2 id="demo-title" tabIndex={-1} className={heading}>Demonstrations</h2>
          <div className="space-y-3 p-4">
            <p className="text-sm text-stone-600">Demos add models and hide existing ones. Undo restores the previous view.</p>
            <div className="flex flex-wrap gap-2">
              {demos.map(demo => <button key={demo.id} type="button" className={buttonClass} disabled={busy}
                onClick={() => { void showDemo(demo.id); }}>{demo.label}</button>)}
            </div>
          </div>
        </section>
        <DesignChat onBoxRequest={handleBoxRequest} />
      </main>
    </div>
  );
}

export default EditorPage;
