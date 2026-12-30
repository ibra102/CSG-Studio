import { useState } from "react";
import type { CadClient, CadView } from "../cad/client.ts";
import { demos } from "../cad/demos.ts";
import type { CadCommand, DemoId } from "../cad/types.ts";
import { buttonClass, CreateModel, ModelProperties, primaryClass } from "../components/CadControls.tsx";
import ScaleForm from "../components/ScaleForm.tsx";
import RotateForm from "../components/RotateForm.tsx";
import { MAX_POSITION_MM } from "../cad/settings.ts";
import ShapePalette from "../components/ShapePalette.tsx";
import ShapeOperations from "../components/ShapeOperations.tsx";
import DesignChat from "../components/DesignChat.tsx";
import SceneViewport from "../components/SceneViewport.tsx";

type EditorPageProps = {
  designId: string;
  signedIn: boolean;
  designName: string;
  onDesignNameChange: (name: string) => void;
  client: CadClient;
  view: CadView;
  onBackToHome: () => void;
  onOpenPrintPreparation: () => void;
};

const panel = "min-w-0 rounded-2xl border border-stone-200 bg-white shadow-[0_4px_20px_-16px_rgba(23,34,28,0.3)]";
const heading = "border-b border-stone-200 px-4 py-3 text-sm font-semibold";

function EditorPage({ client, view, designId, designName, signedIn, onDesignNameChange, onBackToHome, onOpenPrintPreparation }: EditorPageProps) {
  const { scene, busy, notice } = view;
  const [tool, setTool] = useState<"Move" | "Scale" | "Rotate">("Move");
  const [keepProportions, setKeepProportions] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [first, second] = scene.selection.map(id => scene.objects.find(model => model.id === id));
  const active = second ?? first;
  const visibleModels = scene.objects.filter(model => model.visible);
  const listedModels = showHidden ? scene.objects : visibleModels;
  const preview = active?.preview.kind === "ready" ? active.preview : null;
  const ready = visibleModels.some(model => model.preview.kind === "ready");
  const send = (command: CadCommand) => { void client.dispatch(command); };

  async function showDemo(demo: DemoId) {
    const prepared = await client.dispatch({ type: "demo", demo });
    if (demo !== "failure" || !prepared.ok || client.getView().scene !== prepared.scene) return;
    const [a, b] = prepared.scene.selection;
    if (a && b) await client.dispatch({ type: "boolean", operation: "union", a, b });
  }

  async function saveDesign() {
    if (!signedIn || saving || client.getView().busy) return;
    setSaving(true);
    setSaveMessage("");
    try {
      const response = await fetch(`/api/designs/${designId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: designName.trim() || "Untitled model", document: client.exportDesign() }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 204) setSaveMessage(`Saved “${designName.trim() || "Untitled model"}” to your account.`);
      else if (response.status === 401) setSaveMessage("Your session expired. Sign in again to save.");
      else if (response.status === 413) setSaveMessage("This design exceeds the 1 MB save limit.");
      else setSaveMessage("Could not save your design. Check the backend and database, then try again.");
    } catch {
      setSaveMessage("Could not confirm the save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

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
            <h1 id="editor-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">Design editor</h1>
            <p className="mt-1 text-sm text-stone-600">Dimensions in millimeters</p>
            <label htmlFor="design-name" className="mt-4 block text-sm font-medium">Design name</label>
            <input id="design-name" type="text" maxLength={120} value={designName}
              onChange={event => onDesignNameChange(event.currentTarget.value)}
              onBlur={event => onDesignNameChange(event.currentTarget.value.trim() || "Untitled model")}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900" />
            <button type="button" className={`${primaryClass} mt-2`}
              disabled={!signedIn || saving || busy || !scene.objects.length}
              onClick={() => void saveDesign()}>{saving ? "Saving…" : "Save design"}</button>
            <p role="status" className="mt-1 text-sm text-stone-600">{signedIn ? saveMessage : "Sign in to save your design."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={busy || !scene.canUndo} onClick={() => void client.dispatch({ type: "undo" })}>Undo</button>
            <button type="button" className={buttonClass} disabled={busy || !scene.canRedo} onClick={() => void client.dispatch({ type: "redo" })}>Redo</button>
          </div>
        </div>
        <nav aria-label="Workspace sections" className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-stone-700 lg:sr-only lg:focus-within:not-sr-only">
          <a href="#shapes-title">Shapes</a>
          <a href="#models-title">Models</a>
          <a href="#combine-title">Combine shapes</a>
          <a href="#model-preview-title">3D viewport</a>
          <a href="#design-chat-title">Design chat</a>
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

        <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className={panel}>
            <section aria-labelledby="shapes-title">
              <h2 id="shapes-title" tabIndex={-1} className={heading}>Add a shape</h2>
              <ShapePalette busy={busy} onAdd={primitive => void client.dispatch({ type: "create", primitive, unit: "mm" })} />
              <details>
                <summary className="cursor-pointer px-4 pb-3 text-sm font-medium">Custom dimensions and segments</summary>
                <CreateModel send={send} busy={busy} />
              </details>
            </section>
            <section aria-labelledby="models-title">
              <h2 id="models-title" tabIndex={-1} className={`${heading} flex justify-between border-t`}>
                Models <span className="font-normal text-stone-600">{listedModels.length}</span>
              </h2>
              {visibleModels.length !== scene.objects.length && (
                <label className="mx-4 mt-3 flex items-center gap-2 text-sm text-stone-700">
                  <input type="checkbox" checked={showHidden} onChange={event => setShowHidden(event.target.checked)} />
                  Show hidden models
                </label>
              )}
              {scene.objects.length === 0 && <p className="p-4 text-sm text-stone-600">Choose a shape to start.</p>}
              <ul className="max-h-60 space-y-1 overflow-auto p-3 empty:hidden">
                {listedModels.map(model => {
                  const index = scene.selection.indexOf(model.id);
                  const selected = index >= 0;
                  return <li key={model.id}>
                    <button type="button" disabled={busy || (!selected && scene.selection.length === 2)}
                      aria-pressed={selected}
                      onClick={() => void client.dispatch({
                        type: "select",
                        ids: selected ? scene.selection.filter(id => id !== model.id) : [...scene.selection, model.id],
                      })}
                      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium hover:bg-stone-50 aria-pressed:bg-[#edf5e2] disabled:opacity-60">
                      <span className={`grid size-6 shrink-0 place-items-center rounded-md border border-black/10 text-xs font-bold ${index === 0 ? "bg-[#c8f17b]" : index === 1 ? "bg-[#92cef0]" : "bg-white"}`}>
                        {selected && (index === 0 ? "A" : "B")}
                      </span>
                      <span className="min-w-0 break-words">{model.name}{model.triangles === 0 && " (empty)"}{!model.visible && " · Hidden"}</span>
                    </button>
                  </li>;
                })}
              </ul>
            </section>
            <ShapeOperations first={first} second={second} busy={busy}
              onSwap={() => void client.dispatch({ type: "select", ids: [...scene.selection].reverse() })}
              onApply={operation => {
                if (first && second) void client.dispatch({ type: "boolean", operation, a: first.id, b: second.id });
              }} />
            {active && (
              <details className="border-t border-stone-200 p-4">
                <summary className="cursor-pointer text-sm font-semibold">Model properties</summary>
                <div className="mt-3">
                  <p className="mb-3 text-xs text-stone-600">{active.triangles} triangles · {Number(active.volume.toPrecision(6))} mm³</p>
                  <ModelProperties key={active.id} model={active} send={send} busy={busy} />
                </div>
              </details>
            )}
          </div>

          <section aria-labelledby="model-preview-title" className="min-w-0 overflow-hidden rounded-2xl border border-[#26382c] bg-[#17221c] text-stone-100">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <h2 id="model-preview-title" tabIndex={-1} className="text-sm font-medium">3D viewport</h2>
              <span className="text-xs text-stone-300">Perspective</span>
            </div>
            {active && !second && preview && (
              <div className="border-b border-white/10 px-5 py-3">
                <div role="group" aria-label="Model tools" className="mb-3 inline-flex gap-1 rounded-xl bg-black/20 p-1">
                  {(["Move", "Scale", "Rotate"] as const).map(option => (
                    <button key={option} type="button" aria-pressed={tool === option} onClick={() => setTool(option)}
                      className="min-h-10 rounded-lg px-3 text-sm font-semibold text-stone-200 hover:underline aria-pressed:bg-white/15 aria-pressed:text-[#c8f17b] sm:px-5">
                      {option}
                    </button>
                  ))}
                </div>
                {tool === "Rotate" ? (
                  <RotateForm key={active.id} name={active.name} busy={busy}
                    canReset={active.canResetRotation}
                    onReset={() => void client.dispatch({ type: "resetRotation", id: active.id })}
                    onRotate={(axis, angle) => void client.dispatch({ type: "rotate", id: active.id, axis, angle, unit: "deg" })} />
                ) : tool === "Scale" ? (
                  <ScaleForm key={active.revision} name={active.name} bounds={preview.bounds} busy={busy}
                    linked={keepProportions} onLinkChange={setKeepProportions}
                    onScale={factors => void client.dispatch({ type: "scale", id: active.id, factors, anchor: "base" })} />
                ) : (
                  <form key={active.id} onSubmit={event => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    // The form sets a world position, while the engine expects a displacement.
                    const [x, y, z] = preview.origin;
                    const offset = [Number(data.get("X")) - x, Number(data.get("Y")) - y, Number(data.get("Z")) - z] as const;
                    if (offset.every(distance => distance === 0)) return;
                    void client.dispatch({ type: "translate", id: active.id, offset, unit: "mm" });
                  }}>
                    <fieldset disabled={busy}>
                      <legend className="mb-2 break-words text-sm font-medium">Center position of {active.name} (mm)</legend>
                      <div className="grid grid-cols-3 items-end gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
                        {["X", "Y", "Z"].map((axis, index) => (
                          <label key={axis} className="flex min-w-0 flex-col gap-1 text-xs text-stone-200 sm:flex-row sm:items-center sm:gap-2">
                            {axis}
                            <input key={active.revision} type="number" name={axis} required step="any" defaultValue={preview.origin[index]}
                              min={-MAX_POSITION_MM} max={MAX_POSITION_MM}
                              className="min-h-10 w-full min-w-0 rounded-lg border border-white/25 bg-white/10 px-2 font-mono text-sm text-white" />
                          </label>
                        ))}
                        <button type="submit" className="col-span-3 min-h-10 rounded-lg bg-[#c8f17b] px-5 text-sm font-semibold text-[#17221c] hover:bg-lime-200 sm:col-span-1">Move</button>
                      </div>
                    </fieldset>
                  </form>
                )}
              </div>
            )}
            <div className="px-4 pb-4 pt-2 sm:px-5"><SceneViewport snapshot={scene} /></div>
            <div className="border-t border-white/10 bg-[#1d2c22] px-5 py-3 text-xs text-stone-200">
              {second && first ? (
                <p className="break-words">A · {first.name} &nbsp; / &nbsp; B · {second.name}. Deselect one model to move, scale or rotate the other.</p>
              ) : active?.preview.kind === "empty" && notice?.ok && notice.createdId === active.id ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="status" className="max-w-lg text-sm">
                    {active.kind === "difference"
                      ? "The cut removed all of A. Restore both shapes, then swap A and B or move one shape before cutting again."
                      : "The shapes have no shared volume. Restore both shapes and move them closer together."}
                  </p>
                  {scene.canUndo && (
                    <button type="button" disabled={busy} className={buttonClass}
                      onClick={() => void client.dispatch({ type: "undo" })}>Restore both shapes</button>
                  )}
                </div>
              ) : active?.preview.kind === "empty" ? (
                <p>{active.name} has no solid volume.</p>
              ) : active && preview && (
                <div role="status" aria-atomic="true" className="flex flex-wrap justify-between gap-2 break-words">
                  <p>{active.name} · {preview.bounds.max.map((max, axis) =>
                    Number((max - preview.bounds.min[axis]).toPrecision(6))).join(" × ")} mm</p>
                  <p className="font-mono text-[#d7f6ab]">Center (mm) · {preview.origin.map((value, axis) =>
                    `${"XYZ"[axis]} ${Number(value.toPrecision(9))}`).join(" · ")}</p>
                </div>
              )}
            </div>
          </section>
        </div>
        <details className={`${panel} mt-5`}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Demonstrations</summary>
          <div className="space-y-3 border-t border-stone-200 p-4">
            <p className="text-sm text-stone-600">Demos add models and hide existing ones. Undo restores the previous view.</p>
            <div className="flex flex-wrap gap-2">
              {demos.map(demo => <button key={demo.id} type="button" className={buttonClass} disabled={busy}
                onClick={() => void showDemo(demo.id)}>{demo.label}</button>)}
            </div>
          </div>
        </details>
        <DesignChat onBoxRequest={handleBoxRequest} />
      </main>
    </div>
  );
}

export default EditorPage;
