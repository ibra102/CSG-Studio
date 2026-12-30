import { useState, type FormEvent } from "react";
import type { Bounds, Triple } from "../cad/types.ts";

type ScaleFormProps = {
  name: string;
  bounds: Bounds;
  busy: boolean;
  linked: boolean;
  onLinkChange: (linked: boolean) => void;
  onScale: (factors: Triple) => void;
};

const axes = ["Width (X)", "Height (Y)", "Depth (Z)"];

export default function ScaleForm({ name, bounds, busy, linked, onLinkChange, onScale }: ScaleFormProps) {
  const sizes = bounds.max.map((max, axis) => max - bounds.min[axis]);
  const current = sizes.map(size => String(Number(size.toPrecision(10))));
  const [draft, setDraft] = useState(current);
  const [driver, setDriver] = useState(0);
  const changed = draft.some((value, axis) => Number(value) !== Number(current[axis]));

  function changeSize(axis: number, value: string, proportional = linked) {
    setDriver(axis);
    const factor = Number(value) / sizes[axis];
    setDraft(draft.map((current, index) => {
      if (index === axis) return value;
      if (!proportional || factor <= 0 || !Number.isFinite(factor)) return current;
      return String(Number((sizes[index] * factor).toPrecision(10)));
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ratio = (axis: number) => Number(draft[axis]) / sizes[axis];
    const factor = ratio(driver);
    const factors: Triple = linked ? [factor, factor, factor] : [ratio(0), ratio(1), ratio(2)];
    if (factors.every(value => Math.abs(value - 1) < 1e-9)) return;
    onScale(factors);
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="min-w-0">
        <legend className="mb-2 break-words text-sm font-medium">Size of {name} (mm)</legend>
        <div className="grid grid-cols-3 items-end gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
          {axes.map((label, axis) => (
            <label key={label} className="min-w-0 text-xs text-stone-200">
              {label}
              <input type="number" required step="any" value={draft[axis]}
                min={sizes[axis] * 0.001} max={sizes[axis] * 1000}
                onChange={event => changeSize(axis, event.target.value)}
                className="mt-1 min-h-10 w-full min-w-0 rounded-lg border border-white/25 bg-white/10 px-2 font-mono text-sm text-white" />
            </label>
          ))}
          <button type="submit" disabled={!changed} className="col-span-3 min-h-10 rounded-lg bg-[#c8f17b] px-5 text-sm font-semibold text-[#17221c] enabled:hover:bg-lime-200 disabled:opacity-50 sm:col-span-1">Apply scale</button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={linked} className="size-4 accent-[#c8f17b]" onChange={event => {
              onLinkChange(event.target.checked);
              if (event.target.checked) changeSize(driver, draft[driver], true);
            }} />
            Keep proportions
          </label>
          <p className="text-xs text-stone-200">Current size: {current.join(" × ")} mm · Base stays fixed</p>
        </div>
      </fieldset>
    </form>
  );
}
