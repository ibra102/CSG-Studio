import type { BooleanOperation, SceneObject } from "../cad/types.ts";

const operations = [
  { type: "union", label: "Union", hint: "Join both shapes", symbol: "A ∪ B" },
  { type: "difference", label: "Cut", hint: "Remove B from A", symbol: "A − B" },
  { type: "intersection", label: "Intersect", hint: "Keep the overlap", symbol: "A ∩ B" },
] as const;

type ShapeOperationsProps = {
  first?: SceneObject;
  second?: SceneObject;
  busy: boolean;
  onSwap: () => void;
  onApply: (operation: BooleanOperation) => void;
};

export default function ShapeOperations({ first, second, busy, onSwap, onApply }: ShapeOperationsProps) {
  const disabled = busy || !first || !second;
  return (
    <section aria-labelledby="combine-title" className="border-t border-stone-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="combine-title" tabIndex={-1} className="text-sm font-semibold">Combine shapes</h2>
        <button type="button" disabled={disabled} onClick={onSwap}
          className="min-h-9 rounded-lg px-2 text-xs font-semibold text-lime-900 enabled:hover:bg-lime-50 disabled:text-stone-500">
          Swap A and B
        </button>
      </div>
      <p role="status" className="my-2 break-words text-xs leading-5 text-stone-700">
        {!first ? "Choose your first shape in Models." : !second ? `A: ${first.name}. Select another model for B.`
          : `A: ${first.name}. B: ${second.name}.`}
      </p>
      <div className="grid gap-1.5">
        {operations.map(({ type, label, hint, symbol }) => (
          <button key={type} type="button" disabled={disabled} onClick={() => onApply(type)}
            className="flex items-center gap-3 rounded-xl border border-stone-200 p-2 text-left enabled:hover:border-lime-700 enabled:hover:bg-[#edf5e2] disabled:bg-stone-50 disabled:text-stone-600">
            <span aria-hidden="true" className="grid min-h-10 w-14 shrink-0 place-items-center rounded-lg bg-[#17221c] font-mono text-xs text-[#c8f17b] in-disabled:bg-stone-200 in-disabled:text-stone-700">{symbol}</span>
            <span>
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block break-words text-xs text-stone-600">
                {type === "difference" && first && second ? `Cut ${second.name} out of ${first.name}` : hint}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
