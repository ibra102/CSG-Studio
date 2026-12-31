import { boundingBoxesOverlap } from "../mesh/measurements.ts";
import type { BoundingBox } from "../mesh/measurements.ts";
import type { BooleanBudget } from "./budget.ts";

type Branch =
  | { bounds: BoundingBox; count: number; children: readonly [Branch, Branch] }
  | { bounds: BoundingBox; count: number; items: number[] };

const axes = [0, 1, 2];

function partition(boxes: readonly BoundingBox[], items: number[], budget: BooleanBudget): Branch {
  const bounds: BoundingBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  budget.work(items.length);
  for (const index of items) {
    for (const axis of axes) {
      bounds.min[axis] = Math.min(bounds.min[axis], boxes[index].min[axis]);
      bounds.max[axis] = Math.max(bounds.max[axis], boxes[index].max[axis]);
    }
  }
  if (items.length <= 4) return { bounds, count: items.length, items };
  const span = (axis: number) => bounds.max[axis] - bounds.min[axis];
  const axis = axes.reduce((best, candidate) => span(candidate) > span(best) ? candidate : best);
  const center = (index: number) => boxes[index].min[axis] + boxes[index].max[axis];
  items.sort((a, b) => center(a) - center(b) || a - b);
  const mid = Math.floor(items.length / 2);
  return {
    bounds, count: items.length,
    children: [partition(boxes, items.slice(0, mid), budget), partition(boxes, items.slice(mid), budget)],
  };
}

/** Enumerate each pair of overlapping closed boxes once. */
export function overlappingPairs(
  boxes: readonly BoundingBox[], budget: BooleanBudget, visit: (a: number, b: number) => void,
): void {
  if (boxes.length < 2) return;
  const root = partition(boxes, boxes.map((_, index) => index), budget);
  function pair(a: number, b: number): void {
    budget.work();
    if (boundingBoxesOverlap(boxes[a], boxes[b])) visit(Math.min(a, b), Math.max(a, b));
  }
  function across(a: Branch, b: Branch): void {
    budget.work();
    if (!boundingBoxesOverlap(a.bounds, b.bounds)) return;
    if ("children" in a && ("items" in b || a.count >= b.count)) {
      for (const child of a.children) across(child, b);
    } else if ("children" in b) {
      for (const child of b.children) across(a, child);
    } else if ("items" in a) {
      for (const first of a.items) for (const second of b.items) pair(first, second);
    }
  }
  function within(node: Branch): void {
    if ("children" in node) {
      const [a, b] = node.children;
      within(a);
      within(b);
      across(a, b);
    } else {
      for (let a = 0; a < node.items.length; a += 1) {
        for (let b = a + 1; b < node.items.length; b += 1) pair(node.items[a], node.items[b]);
      }
    }
  }
  within(root);
}
