import { sign } from "../math/dyadic.ts";
import {
  classifyPointToPlane, coplanarFacing, distanceTolerance, intersectSegmentPlane, planeFromPoints, planeProjection,
} from "../math/plane.ts";
import type { Plane } from "../math/plane.ts";
import { exactCross, exactDifference, orient2D } from "../math/predicates.ts";
import type { Point2D } from "../math/predicates.ts";
import { requireSupportedCoordinates } from "../math/tolerance.ts";
import { edgeKey } from "./topology.ts";
import type { Point3D } from "./types.ts";

export type PolygonVertex = Readonly<{
  point: Readonly<Point3D>;
  intersection?: Readonly<{ edge: readonly [PolygonVertex, PolygonVertex]; plane: Plane }>;
}>;
export type ConvexPolygon = Readonly<{ vertices: readonly PolygonVertex[]; plane: Plane }>;
export type PolygonSplitContext = Readonly<{ plane: Plane; tolerance: number }>;
export type PolygonSplit =
  | { kind: "front" | "back" | "within-tolerance"; polygon: ConvexPolygon }
  | { kind: "coplanar"; polygon: ConvexPolygon; facing: "same" | "opposite" }
  | { kind: "spanning"; front: ConvexPolygon; back: ConvexPolygon };

type SplitCache = { ids: WeakMap<PolygonVertex, number>; crossings: Map<string, PolygonVertex>; nextId: number };
const contexts = new WeakMap<PolygonSplitContext, SplitCache>();
const verticesCreated = new WeakSet<PolygonVertex>();
const polygonsCreated = new WeakSet<ConvexPolygon>();

export function createPolygonVertex(point: Readonly<Point3D>): PolygonVertex {
  requireSupportedCoordinates(point);
  const vertex: PolygonVertex = Object.freeze({ point: Object.freeze([...point] as Point3D) });
  verticesCreated.add(vertex);
  return vertex;
}

function project(point: Readonly<Point3D>, axis: number): Point2D {
  return [point[(axis + 1) % 3], point[(axis + 2) % 3]];
}

function checkedPolygon(vertices: readonly PolygonVertex[], plane: Plane, tolerance: number): ConvexPolygon {
  const { axis, facing } = planeProjection(plane);
  if (vertices.length < 3) throw new RangeError("A polygon requires at least three vertices.");
  const projected = vertices.map(vertex => {
    if (classifyPointToPlane(plane, vertex.point, tolerance) !== "ON_PLANE") {
      throw new RangeError("Polygon vertex lies outside its supporting plane tolerance.");
    }
    return project(vertex.point, axis);
  });
  if (new Set(projected.map(point => point.join(","))).size !== vertices.length) {
    throw new RangeError("Polygon has repeated or collapsed projected vertices.");
  }
  // Every oriented edge must support the same convex region and have a strictly interior-side witness.
  for (let i = 0; i < projected.length; i += 1) {
    const a = projected[i];
    const b = projected[(i + 1) % projected.length];
    let hasInterior = false;
    for (const c of projected) {
      const turn = orient2D(a, b, c);
      if (turn === -facing) throw new RangeError("Polygon is concave, self-crossing, or has inconsistent winding.");
      if (turn === facing) hasInterior = true;
    }
    if (!hasInterior) throw new RangeError("Polygon has zero projected area.");
  }
  const polygon: ConvexPolygon = Object.freeze({ vertices: Object.freeze([...vertices]), plane });
  polygonsCreated.add(polygon);
  return polygon;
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
  const crossing = intersectSegmentPlane(context.plane, edge[0].point, edge[1].point, context.tolerance);
  if (crossing.kind !== "crossing") throw new RangeError("Expected a proper polygon edge crossing.");
  const vertex = Object.freeze({ point: crossing.point, intersection: Object.freeze({ edge, plane: context.plane }) });
  cache.crossings.set(key, vertex);
  verticesCreated.add(vertex);
  return vertex;
}

export function splitConvexPolygon(polygon: ConvexPolygon, context: PolygonSplitContext): PolygonSplit {
  const cache = contexts.get(context);
  if (!cache || !polygonsCreated.has(polygon)) throw new RangeError("Expected an engine polygon and split context.");
  const { plane, tolerance } = context;
  const vertices = polygon.vertices;
  const sides = vertices.map(vertex => classifyPointToPlane(plane, vertex.point, tolerance));
  const hasFront = sides.includes("FRONT");
  const hasBack = sides.includes("BACK");
  if (!hasFront && !hasBack) {
    const facing = coplanarFacing(polygon.plane, plane);
    if (facing && vertices.every(vertex => classifyPointToPlane(plane, vertex.point) === "ON_PLANE")) {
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
  if (seam.length > 2) {
    const { axis } = planeProjection(polygon.plane);
    const [a, b, ...rest] = seam.map(vertex => project(vertex.point, axis));
    if (rest.some(point => orient2D(a, b, point) !== 0)) {
      throw new RangeError("Tolerance produces an ambiguous polygon seam.");
    }
  }
  return {
    kind: "spanning",
    front: checkedPolygon(front, polygon.plane, tolerance),
    back: checkedPolygon(back, polygon.plane, tolerance),
  };
}
