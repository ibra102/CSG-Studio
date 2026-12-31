import { compareCoordinate, exactPoint } from "../math/homogeneous.ts";
import type { ExactPoint } from "../math/homogeneous.ts";
import { boundingBoxesOverlap } from "../mesh/measurements.ts";
import type { ReadonlyTriangleMesh, TriangleMesh } from "../mesh/types.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";
import type { BooleanOptions } from "./budget.ts";
import { BspContext, BspTree } from "./bsp.ts";
import { constructionOf, rememberConstruction } from "./construction.ts";
import { reverseConvexPolygon } from "../mesh/polygon.ts";
import type { ConvexPolygon } from "../mesh/polygon.ts";
import { reconstructMesh } from "./reconstruct.ts";
import { meshPolygons, prepareOperand, rejectAmbiguousSupports } from "./solid.ts";

type Operation = "union" | "intersection" | "difference";

function combineConvex(a: BspTree, b: BspTree, operation: Operation, context: BspContext): ConvexPolygon[] {
  // Only one copy of a shared outward face can survive. Opposite faces at
  // contact disappear from a union and contribute no volume to intersection.
  if (operation === "intersection") {
    return b.clipAgainstConvex(a.collect(), true, "same").concat(
      a.clipAgainstConvex(b.collect(), true, "neither"),
    );
  }
  if (operation === "difference") {
    const cavity = a.clipAgainstConvex(b.collect(), true, "neither")
      .map(polygon => reverseConvexPolygon(polygon, context.reverse(polygon.plane)));
    return b.clipAgainstConvex(a.collect(), false, "same").concat(cavity);
  }
  return b.clipAgainstConvex(a.collect(), false, "opposite").concat(
    a.clipAgainstConvex(b.collect(), false, "both"),
  );
}

function combine(a: BspTree, b: BspTree, operation: Operation): ConvexPolygon[] {
  if (operation === "intersection") {
    a.invert();
    b.clipTo(a);
    b.invert();
    a.clipTo(b);
    b.clipTo(a);
    a.invert();
    b.invert();
    return a.collect().concat(b.collect());
  }
  if (operation === "difference") a.invert();
  a.clipTo(b);
  b.clipTo(a);
  b.invert();
  b.clipTo(a);
  b.invert();
  if (operation === "difference") {
    a.invert();
    b.invert();
  }
  return a.collect().concat(b.collect());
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
    planes: [...a.triangles.map((_, i) => first?.planes[i]), ...b.triangles.map((_, i) => second?.planes[i])],
  });
  return joined;
}

function identicalMesh(a: TriangleMesh, b: TriangleMesh): boolean {
  return a.vertices.length === b.vertices.length && a.triangles.length === b.triangles.length &&
    a.vertices.every((point, i) => point.every((value, axis) => value === b.vertices[i][axis])) &&
    a.triangles.every((face, i) => face.every((index, corner) => index === b.triangles[i][corner]));
}

function exactExtreme(mesh: TriangleMesh, coordinate: number, axis: number, direction: 1 | -1): ExactPoint {
  const points = constructionOf(mesh)?.points;
  let extreme: ExactPoint | undefined;
  for (const index of new Set(mesh.triangles.flat())) {
    const point = mesh.vertices[index];
    if (point[axis] !== coordinate) continue;
    const position = points?.[index] ?? exactPoint(point);
    if (!extreme || compareCoordinate(position, extreme, axis) === direction) extreme = position;
  }
  return extreme!;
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
  const separatedAt = (left: TriangleMesh, right: TriangleMesh, coordinate: number, axis: number) => {
    budget.work(left.triangles.length + right.triangles.length);
    return compareCoordinate(exactExtreme(left, coordinate, axis, 1), exactExtreme(right, coordinate, axis, -1), axis) <= 0;
  };
  if (operation !== "union" && aBounds.min.some((min, axis) =>
    (min === bBounds.max[axis] && separatedAt(b.mesh, a.mesh, min, axis)) ||
    (bBounds.min[axis] === aBounds.max[axis] && separatedAt(a.mesh, b.mesh, bBounds.min[axis], axis)))) {
    return operation === "difference" ? a.mesh : { vertices: [], triangles: [] };
  }

  const context = new BspContext(tolerance, budget);
  const treeA = new BspTree(context);
  const treeB = new BspTree(context);
  const polygonsA = meshPolygons(a.mesh, budget);
  const polygonsB = meshPolygons(b.mesh, budget);
  rejectAmbiguousSupports(polygonsA, polygonsB, tolerance, budget);
  treeA.buildOperand(polygonsA);
  treeB.buildOperand(polygonsB);
  const boundary = treeA.isConvex && treeB.isConvex
    ? combineConvex(treeA, treeB, operation, context)
    : combine(treeA, treeB, operation);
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
