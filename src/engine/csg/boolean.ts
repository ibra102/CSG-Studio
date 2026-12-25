import { boundingBoxesOverlap } from "../mesh/measurements.ts";
import type { ReadonlyTriangleMesh, TriangleMesh } from "../mesh/types.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";
import type { BooleanOptions } from "./budget.ts";
import { BspContext, BspTree } from "./bsp.ts";
import { constructionOf, rememberConstruction } from "./construction.ts";
import { reconstructMesh } from "./reconstruct.ts";
import { meshPolygons, prepareOperand } from "./solid.ts";

type Operation = "union" | "intersection" | "difference";

function combine(a: BspTree, b: BspTree, operation: Operation): void {
  if (operation === "intersection") {
    a.invert();
    b.clipTo(a);
    b.invert();
    a.clipTo(b);
    b.clipTo(a);
    a.build(b.collect());
    a.invert();
    return;
  }
  if (operation === "difference") a.invert();
  a.clipTo(b);
  b.clipTo(a);
  b.invert();
  b.clipTo(a);
  b.invert();
  a.build(b.collect());
  if (operation === "difference") a.invert();
}

function appendMeshes(a: TriangleMesh, b: TriangleMesh): TriangleMesh {
  const offset = a.vertices.length;
  const joined: TriangleMesh = {
    vertices: a.vertices.concat(b.vertices),
    triangles: a.triangles.concat(b.triangles.map(([i, j, k]) => [i + offset, j + offset, k + offset])),
  };
  const first = constructionOf(a);
  const second = constructionOf(b);
  if (first || second) rememberConstruction(joined, {
    points: [...(first?.points ?? a.vertices.map(() => undefined)), ...(second?.points ?? b.vertices.map(() => undefined))],
    planes: [...(first?.planes ?? a.triangles.map(() => undefined)), ...(second?.planes ?? b.triangles.map(() => undefined))],
  });
  return joined;
}

function identicalMesh(a: TriangleMesh, b: TriangleMesh): boolean {
  return a.vertices.length === b.vertices.length && a.triangles.length === b.triangles.length &&
    a.vertices.every((point, i) => point.every((value, axis) => value === b.vertices[i][axis])) &&
    a.triangles.every((face, i) => face.every((index, corner) => index === b.triangles[i][corner]));
}

function booleanOperation(
  first: ReadonlyTriangleMesh, second: ReadonlyTriangleMesh, operation: Operation, options: BooleanOptions,
): TriangleMesh {
  const budget = new BooleanBudget(options);
  const a = prepareOperand(first, "Operand A", budget);
  const b = prepareOperand(second, "Operand B", budget);
  const extent = (axis: number) => Math.max(
    a.bounds ? a.bounds.max[axis] - a.bounds.min[axis] : 0,
    b.bounds ? b.bounds.max[axis] - b.bounds.min[axis] : 0,
  );
  const tolerance = options.tolerance ?? 64 * Number.EPSILON * Math.max(extent(0), extent(1), extent(2));
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("Boolean tolerance must be finite and nonnegative.");

  if (!a.bounds || !b.bounds) {
    if (operation === "union") return a.bounds ? a.mesh : b.mesh;
    return operation === "difference" ? a.mesh : { vertices: [], triangles: [] };
  }
  if (identicalMesh(a.mesh, b.mesh)) {
    return operation === "difference" ? { vertices: [], triangles: [] } : a.mesh;
  }
  if (!boundingBoxesOverlap(a.bounds, b.bounds)) {
    if (operation === "union") return appendMeshes(a.mesh, b.mesh);
    return operation === "difference" ? a.mesh : { vertices: [], triangles: [] };
  }
  const aBounds = a.bounds;
  const bBounds = b.bounds;
  if (operation !== "union" && aBounds.min.some((min, i) => min === bBounds.max[i] || bBounds.min[i] === aBounds.max[i])) {
    return operation === "difference" ? a.mesh : { vertices: [], triangles: [] };
  }

  const context = new BspContext(tolerance, budget);
  const treeA = new BspTree(context);
  const treeB = new BspTree(context);
  treeA.build(meshPolygons(a.mesh, budget));
  treeB.build(meshPolygons(b.mesh, budget));
  combine(treeA, treeB, operation);
  const boundary = treeA.collect();
  if (operation === "union" && boundary.length === 0) {
    throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Union of two nonempty solids lost its entire boundary.");
  }
  return reconstructMesh(boundary, budget, tolerance);
}

export function union(a: ReadonlyTriangleMesh, b: ReadonlyTriangleMesh, options: BooleanOptions = {}): TriangleMesh {
  return booleanOperation(a, b, "union", options);
}

export function intersection(a: ReadonlyTriangleMesh, b: ReadonlyTriangleMesh, options: BooleanOptions = {}): TriangleMesh {
  return booleanOperation(a, b, "intersection", options);
}

export function difference(a: ReadonlyTriangleMesh, b: ReadonlyTriangleMesh, options: BooleanOptions = {}): TriangleMesh {
  return booleanOperation(a, b, "difference", options);
}
