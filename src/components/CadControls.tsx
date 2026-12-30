import { useId, useState } from "react";
import type { FormEvent } from "react";
import {
  MAX_POSITION_MM, MAX_RADIAL_SEGMENTS, MAX_SIZE_MM, MAX_SPHERE_HEIGHT, MAX_SPHERE_WIDTH, MIN_SIZE_MM, primitiveDefaults,
} from "../cad/settings.ts";
import type { Axis, CadCommand, Primitive, SceneObject, Triple } from "../cad/types.ts";

export type SendCommand = (command: CadCommand) => void;

export const buttonClass = "inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 enabled:hover:border-lime-700 enabled:hover:bg-[#edf5e2] disabled:opacity-45";
export const primaryClass = "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#17221c] px-3 py-2 text-sm font-semibold text-white enabled:hover:bg-[#304335] disabled:opacity-45";
export const inputClass = "w-full min-w-0 rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-2 text-sm focus:border-lime-700 focus:bg-white";

function value(data: FormData, key: string): number {
  const raw = data.get(key);
  return typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
}

function NumericInput({ field, label, initial, min, max, step = "any" }: {
  field: string; label: string; initial: number; min?: number; max?: number; step?: number | "any";
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block min-w-0 space-y-1 text-xs font-medium text-stone-700">
      <span>{label}</span>
      <input id={id} name={field} type="number" required defaultValue={initial} min={min} max={max} step={step} className={inputClass} />
    </label>
  );
}

function readPrimitive(kind: Primitive["kind"], data: FormData): Primitive {
  const number = (key: string) => value(data, key);
  switch (kind) {
    case "cube": return { kind, size: number("size") };
    case "cuboid": return { kind, width: number("width"), height: number("height"), depth: number("depth") };
    case "cone":
    case "cylinder": return { kind, radius: number("radius"), height: number("height"), segments: number("segments") };
    case "sphere": return { kind, radius: number("radius"), widthSegments: number("widthSegments"), heightSegments: number("heightSegments") };
    case "pyramid": return { kind, radius: number("radius"), height: number("height"), sides: number("sides") };
  }
}

function PrimitiveFields({ defaults }: { defaults: Primitive }) {
  const size = (field: string, label: string, initial: number) =>
    <NumericInput field={field} label={`${label} (mm)`} initial={initial} min={MIN_SIZE_MM} max={MAX_SIZE_MM} />;
  switch (defaults.kind) {
    case "cube": return size("size", "Side length", defaults.size);
    case "cuboid": return <>{size("width", "Width", defaults.width)}{size("height", "Height", defaults.height)}{size("depth", "Depth", defaults.depth)}</>;
    case "cone":
    case "cylinder": return <>{size("radius", "Radius", defaults.radius)}{size("height", "Height", defaults.height)}
      <NumericInput field="segments" label="Segments" initial={defaults.segments} min={3} max={MAX_RADIAL_SEGMENTS} step={1} /></>;
    case "sphere": return <>{size("radius", "Radius", defaults.radius)}
      <NumericInput field="widthSegments" label="Width segments" initial={defaults.widthSegments} min={3} max={MAX_SPHERE_WIDTH} step={1} />
      <NumericInput field="heightSegments" label="Height segments" initial={defaults.heightSegments} min={2} max={MAX_SPHERE_HEIGHT} step={1} /></>;
    case "pyramid": return <>{size("radius", "Radius", defaults.radius)}{size("height", "Height", defaults.height)}
      <NumericInput field="sides" label="Base sides" initial={defaults.sides} min={3} max={MAX_RADIAL_SEGMENTS} step={1} /></>;
  }
}

export function CreateModel({ send, busy }: { send: SendCommand; busy: boolean }) {
  const [kind, setKind] = useState<Primitive["kind"]>("cuboid");
  const id = useId();
  return (
    <form className="space-y-3 border-t border-stone-200 p-4" onSubmit={event => {
      event.preventDefault();
      send({ type: "create", primitive: readPrimitive(kind, new FormData(event.currentTarget)), unit: "mm" });
    }}>
      <fieldset className="space-y-3" disabled={busy}>
        <legend className="text-sm font-semibold">Add primitive</legend>
        <label htmlFor={id} className="block text-xs font-medium text-stone-700">Shape</label>
        <select id={id} className={inputClass} value={kind} onChange={event => setKind(event.target.value as Primitive["kind"])}>
          {Object.keys(primitiveDefaults).map(shape => <option key={shape} value={shape}>{shape[0].toUpperCase() + shape.slice(1)}</option>)}
        </select>
        <div key={kind} className="grid gap-2"><PrimitiveFields defaults={primitiveDefaults[kind]} /></div>
        <button className={primaryClass} type="submit">Create model</button>
      </fieldset>
    </form>
  );
}

function TransformForm({ model, send, busy }: { model: SceneObject; send: SendCommand; busy: boolean }) {
  const [mode, setMode] = useState<"translate" | "rotate" | "scale">("translate");
  const axis = useId();
  const transform = useId();
  const rotating = mode === "rotate";
  const scaling = mode === "scale";
  const label = rotating ? "Rotate" : scaling ? "Scale" : "Translate";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const id = model.id;
    if (mode === "rotate") {
      send({ type: "rotate", id, axis: data.get("axis") as Axis, angle: value(data, "angle"), unit: "deg" });
    } else {
      const triple: Triple = [value(data, "x"), value(data, "y"), value(data, "z")];
      send(mode === "scale" ? { type: "scale", id, factors: triple } : { type: "translate", id, offset: triple, unit: "mm" });
    }
  }
  return (
    <form onSubmit={submit} className="border-t border-stone-200 pt-4">
      <fieldset disabled={busy || model.triangles === 0} className="space-y-3 disabled:opacity-60">
        <legend className="mb-2 text-sm font-semibold">Transform model</legend>
        <label htmlFor={transform} className="block text-xs font-medium text-stone-700">Transform</label>
        <select id={transform} value={mode} className={inputClass}
          onChange={event => setMode(event.target.value as typeof mode)}>
          <option value="translate">Translate</option><option value="rotate">Rotate</option><option value="scale">Scale</option>
        </select>
        {rotating ? (
          <div className="grid grid-cols-[70px_1fr] items-end gap-2">
            <label htmlFor={axis} className="space-y-1 text-xs font-medium text-stone-700">Axis
              <select id={axis} name="axis" className={inputClass}><option value="x">X</option><option value="y">Y</option><option value="z">Z</option></select>
            </label>
            <NumericInput field="angle" label="Angle (°)" initial={15} min={-360} max={360} />
          </div>
        ) : (
          <div key={mode} className="grid grid-cols-3 gap-2">
            {["x", "y", "z"].map(dimension =>
              <NumericInput key={dimension} field={dimension} label={`${dimension.toUpperCase()}${scaling ? "" : " (mm)"}`}
                initial={scaling ? 1 : 0} min={-(scaling ? 1000 : MAX_POSITION_MM)} max={scaling ? 1000 : MAX_POSITION_MM} />)}
          </div>
        )}
        <p className="text-xs text-stone-600">{mode === "translate" ? "Offsets are relative to the current position." : "Uses the model’s bounding-box center."}</p>
        <button className={primaryClass} type="submit">{label} model</button>
      </fieldset>
    </form>
  );
}

export function ModelProperties({ model, send, busy }: { model: SceneObject; send: SendCommand; busy: boolean }) {
  const nameId = useId();
  return (
    <div className="space-y-4">
      <form key={model.name} onSubmit={event => {
        event.preventDefault();
        send({ type: "rename", id: model.id, name: String(new FormData(event.currentTarget).get("name") ?? "") });
      }}>
        <fieldset disabled={busy} className="space-y-2">
          <label htmlFor={nameId} className="block text-xs font-medium text-stone-700">Model name</label>
          <input id={nameId} name="name" defaultValue={model.name} required maxLength={80} className={inputClass} />
          <button type="submit" className={buttonClass}>Rename</button>
        </fieldset>
      </form>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={buttonClass}
          onClick={() => send({ type: "visibility", id: model.id, visible: !model.visible })}>{model.visible ? "Hide" : "Show"}</button>
        <button type="button" disabled={busy} className={buttonClass}
          onClick={() => send({ type: "delete", id: model.id })}>Delete</button>
      </div>
      {model.triangles === 0 && <p className="text-xs text-stone-600">Empty solid result. It can be inspected, removed, or used as a Boolean operand.</p>}
      {model.preview.kind === "invalid" && <p className="text-xs text-red-800">{model.preview.reason}</p>}
      <TransformForm model={model} send={send} busy={busy} />
    </div>
  );
}
