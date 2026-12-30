import { useState } from "react";
import type { Axis } from "../cad/types.ts";

type RotateFormProps = {
  name: string;
  busy: boolean;
  canReset: boolean;
  onReset: () => void;
  onRotate: (axis: Axis, angle: number) => void;
};

export default function RotateForm({ name, busy, canReset, onReset, onRotate }: RotateFormProps) {
  const [axis, setAxis] = useState<Axis>("y");
  const [angle, setAngle] = useState("45");

  return (
    <form onSubmit={event => {
      event.preventDefault();
      onRotate(axis, Number(angle));
    }}>
      <fieldset disabled={busy} className="min-w-0">
        <legend className="mb-2 break-words text-sm font-medium">Rotate {name} around its center</legend>
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <fieldset className="min-w-0">
            <legend className="mb-1 text-xs text-stone-200">Axis</legend>
            <div className="grid grid-cols-3 gap-1">
              {(["x", "y", "z"] as const).map(value => (
                <label key={value} className="grid min-h-10 cursor-pointer place-items-center rounded-lg border border-white/25 text-sm font-semibold uppercase hover:bg-white/10 has-checked:border-[#c8f17b] has-checked:bg-[#c8f17b]/15 has-checked:text-[#c8f17b] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white">
                  <input type="radio" name="axis" value={value} checked={axis === value}
                    onChange={() => setAxis(value)} className="sr-only" />
                  {value}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="min-w-0 text-xs text-stone-200">
            Angle (degrees)
            <input type="number" required min={-360} max={360} step="any" value={angle}
              onChange={event => setAngle(event.target.value)} aria-describedby="rotation-help"
              className="mt-1 min-h-10 w-full rounded-lg border border-white/25 bg-white/10 px-2 font-mono text-sm text-white" />
          </label>
          <button type="submit" disabled={Number(angle) % 360 === 0}
            className="col-span-2 min-h-10 rounded-lg bg-[#c8f17b] px-5 text-sm font-semibold text-[#17221c] enabled:hover:bg-lime-200 disabled:opacity-50 sm:col-span-1">
            Apply rotation
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p id="rotation-help" className="min-w-40 flex-1 text-xs leading-5 text-stone-200">
            Each click adds a turn. Reset restores the original orientation and keeps moves and scale factors.
          </p>
          <button type="button" disabled={!canReset} onClick={onReset}
            className="min-h-10 rounded-lg border border-white/25 px-3 text-sm font-medium enabled:hover:bg-white/10 disabled:opacity-50">
            <span aria-hidden="true">↺ </span>Reset rotation
          </button>
        </div>
      </fieldset>
    </form>
  );
}
