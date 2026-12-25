import type { CadCommand, DemoId, ObjectId, Primitive, Triple } from "./types.ts";

export const demos: readonly { id: DemoId; label: string }[] = [
  { id: "cubes", label: "Overlapping cubes" },
  { id: "drilled", label: "Drilled block" },
  { id: "two-holes", label: "Two-hole block" },
  { id: "mixed", label: "Tilted cylinder" },
  { id: "empty", label: "Empty intersection" },
  { id: "failure", label: "Non-manifold contact" },
];

type Edit = Exclude<CadCommand, { type: "demo" | "undo" | "redo" | "inspect" }>;

export function runDemo(demo: DemoId, apply: (command: Edit) => ObjectId | undefined): ObjectId | undefined {
  const create = (primitive: Primitive, name: string, offset?: Triple) => {
    const id = apply({ type: "create", primitive, unit: "mm", name })!;
    if (offset) apply({ type: "translate", id, offset, unit: "mm" });
    return id;
  };
  const box = (name: string, offset?: Triple) => create({ kind: "cube", size: 20 }, name, offset);
  const tool = (radius: number, name: string, offset?: Triple) =>
    create({ kind: "cylinder", radius, height: 30, segments: 8 }, name, offset);

  switch (demo) {
    case "cubes": {
      let result: ObjectId | undefined;
      for (const [operation, x, name] of [
        ["union", -42, "Cube union"], ["intersection", 0, "Cube intersection"], ["difference", 42, "Cube difference"],
      ] as const) {
        const a = box(`${name} · A`, [x, 0, 0]);
        const b = box(`${name} · B`, [x + 10, 0, 0]);
        result = apply({ type: "boolean", operation, a, b, name });
      }
      return result;
    }
    case "drilled":
      return apply({ type: "boolean", operation: "difference", a: box("Block"), b: tool(7, "Drill"), name: "Drilled block" });
    case "two-holes": {
      const a = box("Block");
      const left = tool(3, "Left drill", [-5, 0, 0]);
      const right = tool(3, "Right drill", [5, 0, 0]);
      const first = apply({ type: "boolean", operation: "difference", a, b: left, name: "First cut" })!;
      return apply({ type: "boolean", operation: "difference", a: first, b: right, name: "Two-hole block" });
    }
    case "mixed": {
      const a = box("Block");
      const b = tool(5.5, "Cylinder");
      apply({ type: "rotate", id: b, axis: "z", angle: 14, unit: "deg" });
      return apply({ type: "boolean", operation: "difference", a, b, name: "Angled bore" });
    }
    case "empty":
      return apply({ type: "boolean", operation: "intersection",
        a: box("Separated cube A"), b: box("Separated cube B", [30, 0, 0]), name: "Empty intersection" });
    case "failure": {
      const a = box("Edge contact A");
      const b = box("Edge contact B", [20, 20, 0]);
      apply({ type: "select", ids: [a, b] });
      return;
    }
  }
}
