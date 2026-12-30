import { primitiveDefaults } from "../cad/settings.ts";
import type { Primitive } from "../cad/types.ts";

type ShapePaletteProps = {
  onAdd: (shape: Primitive) => void;
  busy: boolean;
};

const shapes = [
  { kind: "cube", label: "Cube", path: "M16 2 29 9v14l-13 7L3 23V9Z M3 9l13 7 13-7 M16 16v14" },
  { kind: "cuboid", label: "Box", path: "M2 10 12 5l18 7v10l-10 5-18-7Z M2 10l18 7 10-5 M20 17v10" },
  { kind: "cylinder", label: "Cylinder", path: "M5 8a11 5 0 1 0 22 0 11 5 0 1 0-22 0 M5 8v16a11 5 0 0 0 22 0V8" },
  { kind: "cone", label: "Cone", path: "M4 24 16 3l12 21a12 5 0 0 1-24 0Z M4 24a12 5 0 0 1 24 0" },
  { kind: "sphere", label: "Sphere", path: "M3 16a13 13 0 1 0 26 0 13 13 0 1 0-26 0 M3 16a13 5 0 1 0 26 0 13 5 0 1 0-26 0 M16 3a6 13 0 1 0 0 26 6 13 0 1 0 0-26" },
  { kind: "pyramid", label: "Pyramid", path: "M16 3 2 22l15 7 13-8Z M16 3l1 26" },
] as const;

export default function ShapePalette({ onAdd, busy }: ShapePaletteProps) {
  return (
    <fieldset disabled={busy} className="min-w-0 p-4">
      <legend className="sr-only">Add a shape</legend>
      <div className="grid grid-cols-3 gap-2">
        {shapes.map(shape => (
          <button key={shape.kind} type="button" aria-label={`Add ${shape.label}`}
            onClick={() => onAdd(primitiveDefaults[shape.kind])}
            className="group flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-[#f7f8f4] text-xs font-medium text-stone-800 transition-colors enabled:hover:border-[#17221c] enabled:hover:bg-[#17221c] enabled:hover:text-white disabled:opacity-50">
            <svg viewBox="0 0 32 32" className="size-8 text-[#365336] group-enabled:group-hover:text-[#c8f17b]" aria-hidden="true">
              <path d={shape.path} stroke="currentColor" fill="none" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            {shape.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
