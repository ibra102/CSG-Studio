import { sign } from "../math/dyadic.ts";
import {
  classifyPointToPlane, coplanarFacing, distanceTolerance, exactPlaneEquation,
  intersectSegmentPlane, planeFromPoints, planeProjection,
} from "../math/plane.ts";
import type { Plane } from "../math/plane.ts";
import { exactCross, exactDifference, orient2D } from "../math/predicates.ts";
import type { Point2D } from "../math/predicates.ts";
import { requireSupportedCoordinates } from "../math/tolerance.ts";
import { edgeKey } from "./topology.ts";
import type { Point3D } from "./types.ts";
import {
  bitWidth, evaluate, exactCrossing, exactKey, exactPoint, integerSign, projectedSign, roundPoint, withinRoundingError,
} from "../math/homogeneous.ts";
import type { ExactPlane, ExactPoint } from "../math/homogeneous.ts";

export type PolygonVertex = Readonly<{
  point: Readonly<Point3D>;
  source?: Readonly<{ operand: object; index: number }>;
  intersection?: Readonly<{ edge: readonly [PolygonVertex, PolygonVertex]; plane: Plane }>;
}>;
export type ConvexPolygon = Readonly<{ vertices: readonly PolygonVertex[]; plane: Plane }>;
export type PolygonSplitContext = Readonly<{ plane: Plane; tolerance: number }>;
export type PolygonSplit =
  | { kind: "front" | "back" | "within-tolerance"; polygon: ConvexPolygon }
  | { kind: "coplanar"; polygon: ConvexPolygon; facing: "same" | "opposite" }
  | { kind: "spanning"; front: ConvexPolygon; back: ConvexPolygon };

type ExactCut = { equation: ExactPlane; charge: (bits: number) => void };
type SplitCache = {
  ids: WeakMap<PolygonVertex, number>;
  crossings: Map<string, PolygonVertex>;
  nextId: number;
  exact?: ExactCut;
};
const contexts = new WeakMap<PolygonSplitContext, SplitCache>();
const verticesCreated = new WeakSet<PolygonVertex>();
const polygonsCreated = new WeakSet<ConvexPolygon>();
const positions = new WeakMap<PolygonVertex, ExactPoint>();

export function createPolygonVertex(point: Readonly<Point3D>): PolygonVertex {
  return makePolygonVertex(point);
}

export function createIndexedPolygonVertex(
  point: Readonly<Point3D>, operand: object, index: number, exact?: ExactPoint,
): PolygonVertex {
  const vertex = makePolygonVertex(point, Object.freeze({ operand, index }));
  if (exact) positions.set(vertex, exact);
  return vertex;
}

function makePolygonVertex(point: Readonly<Point3D>, source?: PolygonVertex["source"]): PolygonVertex {
  requireSupportedCoordinates(point);
  const position = Object.freeze([...point] as Point3D);
  const vertex: PolygonVertex = Object.freeze(source ? { point: position, source } : { point: position });
  verticesCreated.add(vertex);
  return vertex;
}

export function polygonPosition(vertex: PolygonVertex): ExactPoint {
  const cached = positions.get(vertex);
  if (cached) return cached;
  const exact = exactPoint(vertex.point);
  positions.set(vertex, exact);
  return exact;
}

export function project(point: Readonly<Point3D>, axis: number): Point2D {
  return [point[(axis + 1) % 3], point[(axis + 2) % 3]];
}

export function projectedInteriorsOverlap(a: ConvexPolygon, b: ConvexPolygon): boolean {
  const { axis, facing } = planeProjection(a.plane);
  const first = a.vertices.map(polygonPosition);
  const second = b.vertices.map(polygonPosition);
  const separated = (boundary: ExactPoint[], test: ExactPoint[], direction: number) =>
    boundary.some((point, i) => test.every(candidate =>
      projectedSign(point, boundary[(i + 1) % boundary.length], candidate, axis) !== direction));
  return !separated(first, second, facing) && !separated(second, first, planeProjection(b.plane).facing);
}

export function reverseConvexPolygon(polygon: ConvexPolygon, reversedPlane: Plane): ConvexPolygon {
  const reversed = Object.freeze({ vertices: Object.freeze([...polygon.vertices].reverse()), plane: reversedPlane });
  polygonsCreated.add(reversed);
  return reversed;
}

function checkedPolygon(
  vertices: readonly PolygonVertex[], plane: Plane, tolerance: number, exactSupport?: ExactPlane,
): ConvexPolygon {
  const { axis, facing } = planeProjection(plane);
  if (vertices.length < 3) throw new RangeError("A polygon requires at least three vertices.");
  let turn: (a: number, b: number, c: number) => number;
  let keys: string[];
  if (exactSupport) {
    const exact = vertices.map(polygonPosition);
    if (exact.some(point => evaluate(exactSupport, point) !== 0n)) {
      throw new RangeError("Exact polygon vertex leaves its supporting plane.");
    }
    keys = exact.map(exactKey);
    turn = (a, b, c) => projectedSign(exact[a], exact[b], exact[c], axis);
  } else {
    const projected = vertices.map(vertex => {
      if (classifyPointToPlane(plane, vertex.point, tolerance) !== "ON_PLANE") {
        throw new RangeError("Polygon vertex lies outside its supporting plane tolerance.");
      }
      return project(vertex.point, axis);
    });
    keys = projected.map(point => point.join(","));
    turn = (a, b, c) => orient2D(projected[a], projected[b], projected[c]);
  }
  if (new Set(keys).size !== vertices.length) throw new RangeError("Polygon has repeated or collapsed projected vertices.");

  // Every oriented edge must support the same convex region and have a strictly interior-side witness.
  for (let i = 0; i < vertices.length; i += 1) {
    const next = (i + 1) % vertices.length;
    let hasInterior = false;
    for (let j = 0; j < vertices.length; j += 1) {
      const orientation = turn(i, next, j);
      if (orientation === -facing) throw new RangeError("Polygon is concave, self-crossing, or has inconsistent winding.");
      if (orientation === facing) hasInterior = true;
    }
    if (!hasInterior) throw new RangeError("Polygon has zero projected area.");
  }
  const polygon: ConvexPolygon = Object.freeze({ vertices: Object.freeze([...vertices]), plane });
  polygonsCreated.add(polygon);
  return polygon;
}

export function createSupportedPolygon(vertices: readonly PolygonVertex[], plane: Plane): ConvexPolygon {
  return checkedPolygon(vertices, plane, 0, exactPlaneEquation(plane));
}

export function createConvexPolygon(vertices: readonly PolygonVertex[]): ConvexPolygon {
  if (!Array.isArray(vertices) || vertices.length < 3 || Array.from(vertices).some(vertex => !verticesCreated.has(vertex))) {
    throw new RangeError("Expected at least three engine polygon vertices.");
  }
  const a = vertices[0].point;
  for (let i = 1; i + 1 < vertices.length; i += 1) {
    const b = vertices[i].point;
    const c = vertices[i + 1].point;
    if (exactCross(exactDifference(b, a), exactDifference(c, a)).some(component => sign(component) !== 0)) {
      return checkedPolygon(vertices, planeFromPoints(a, b, c), 0);
    }
  }
  throw new RangeError("Polygon has zero area.");
}

export function createPolygonSplitContext(plane: Plane, tolerance = 0): PolygonSplitContext {
  planeProjection(plane);
  distanceTolerance(tolerance);
  const context = Object.freeze({ plane, tolerance });
  contexts.set(context, { ids: new WeakMap(), crossings: new Map(), nextId: 0 });
  return context;
}

export function createExactPolygonSplitContext(
  plane: Plane, tolerance: number, charge: (bits: number) => void,
): PolygonSplitContext {
  const context = createPolygonSplitContext(plane, tolerance);
  contexts.get(context)!.exact = { equation: exactPlaneEquation(plane), charge };
  return context;
}

function vertexId(cache: SplitCache, vertex: PolygonVertex): number {
  const existing = cache.ids.get(vertex);
  if (existing !== undefined) return existing;
  const id = cache.nextId++;
  cache.ids.set(vertex, id);
  return id;
}

function crossingVertex(
  context: PolygonSplitContext, cache: SplitCache, a: PolygonVertex, b: PolygonVertex,
): PolygonVertex {
  const idA = vertexId(cache, a);
  const idB = vertexId(cache, b);
  const key = edgeKey([idA, idB]);
  const cached = cache.crossings.get(key);
  if (cached) return cached;
  const edge = Object.freeze(idA < idB ? [a, b] as const : [b, a] as const);
  let point: Readonly<Point3D>;
  let exact: ExactPoint | undefined;
  if (cache.exact) {
    const first = polygonPosition(edge[0]);
    const second = polygonPosition(edge[1]);
    const equation = cache.exact.equation;
    const width = bitWidth(first) + bitWidth(second) + bitWidth(equation);
    cache.exact.charge(width);
    exact = exactCrossing(first, second, evaluate(equation, first), evaluate(equation, second));
    cache.exact.charge(bitWidth(exact));
    point = Object.freeze(roundPoint(exact));
    if (context.tolerance === 0 && !withinRoundingError(exact, point, 0)) {
      throw new RangeError("Segment-plane crossing is not exactly representable at zero tolerance.");
    }
  } else {
    const crossing = intersectSegmentPlane(context.plane, edge[0].point, edge[1].point, context.tolerance);
    if (crossing.kind !== "crossing") throw new RangeError("Expected a proper polygon edge crossing.");
    point = crossing.point;
  }
  const vertex = Object.freeze({ point, intersection: Object.freeze({ edge, plane: context.plane }) });
  if (exact) positions.set(vertex, exact);
  cache.crossings.set(key, vertex);
  verticesCreated.add(vertex);
  return vertex;
}

export function splitConvexPolygon(polygon: ConvexPolygon, context: PolygonSplitContext): PolygonSplit {
  const cache = contexts.get(context);
  if (!cache || !polygonsCreated.has(polygon)) throw new RangeError("Expected an engine polygon and split context.");
  const { plane, tolerance } = context;
  const vertices = polygon.vertices;
  const equation = cache.exact?.equation;
  const sides = vertices.map(vertex => {
    if (!equation) return classifyPointToPlane(plane, vertex.point, tolerance);
    const orientation = integerSign(evaluate(equation, polygonPosition(vertex)));
    return orientation === 0 ? "ON_PLANE" : orientation === 1 ? "FRONT" : "BACK";
  });
  const hasFront = sides.includes("FRONT");
  const hasBack = sides.includes("BACK");
  if (!hasFront && !hasBack) {
    const facing = coplanarFacing(polygon.plane, plane);
    if (facing && (equation || vertices.every(vertex => classifyPointToPlane(plane, vertex.point) === "ON_PLANE"))) {
      return { kind: "coplanar", polygon, facing };
    }
    return { kind: "within-tolerance", polygon };
  }
  if (!hasBack) return { kind: "front", polygon };
  if (!hasFront) return { kind: "back", polygon };

  const front: PolygonVertex[] = [];
  const back: PolygonVertex[] = [];
  const seam: PolygonVertex[] = [];
  for (let i = 0; i < vertices.length; i += 1) {
    const next = (i + 1) % vertices.length;
    const vertex = vertices[i];
    const side = sides[i];
    if (side !== "BACK") front.push(vertex);
    if (side !== "FRONT") back.push(vertex);
    if (side === "ON_PLANE") seam.push(vertex);
    if (side !== "ON_PLANE" && sides[next] !== "ON_PLANE" && side !== sides[next]) {
      const crossing = crossingVertex(context, cache, vertex, vertices[next]);
      front.push(crossing);
      back.push(crossing);
      seam.push(crossing);
    }
  }
  if (!equation && seam.length > 2) {
    const { axis } = planeProjection(polygon.plane);
    const [a, b, ...rest] = seam.map(vertex => project(vertex.point, axis));
    if (rest.some(point => orient2D(a, b, point) !== 0)) {
      throw new RangeError("Tolerance produces an ambiguous polygon seam.");
    }
  }
  const exactSupport = equation && exactPlaneEquation(polygon.plane);
  return {
    kind: "spanning",
    front: checkedPolygon(front, polygon.plane, tolerance, exactSupport),
    back: checkedPolygon(back, polygon.plane, tolerance, exactSupport),
  };
}
