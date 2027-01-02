import { classifyPointToPlane, exactPlaneEquation, planeProjection } from "../math/plane.ts";
import type { Plane } from "../math/plane.ts";
import { bitWidth, collinear, compareCoordinate, exactKey, projectedSign, withinRoundingError } from "../math/homogeneous.ts";
import type { ExactPoint } from "../math/homogeneous.ts";
import { orient2D } from "../math/predicates.ts";
import { isDegenerateTriangle } from "../mesh/normals.ts";
import { polygonPosition, project, projectedInteriorsOverlap } from "../mesh/polygon.ts";
import type { ConvexPolygon } from "../mesh/polygon.ts";
import type { Point3D, TriangleMesh } from "../mesh/types.ts";
import { validateMesh } from "../mesh/validation.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";
import { boundsOf, checkShells } from "./solid.ts";
import { rememberConstruction } from "./construction.ts";
import { checkTriangleContacts } from "./contact.ts";
import { overlappingPairs } from "./spatial.ts";

function rejectCoincidentFaces(polygons: readonly ConvexPolygon[], budget: BooleanBudget): void {
  const groups = new Map<string, ConvexPolygon[]>();
  for (const polygon of polygons) {
    budget.work();
    const equation = exactPlaneEquation(polygon.plane);
    const direction = equation.find(value => value !== 0n)!;
    const key = (direction > 0n ? equation : equation.map(value => -value)).join(",");
    const group = groups.get(key);
    if (group) group.push(polygon);
    else groups.set(key, [polygon]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const bounds = group.map(polygon => boundsOf(polygon.vertices.map(vertex => vertex.point)));
    overlappingPairs(bounds, budget, (i, j) => {
      budget.work(2 * group[i].vertices.length * group[j].vertices.length);
      if (projectedInteriorsOverlap(group[i], group[j])) {
        throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Surviving coplanar faces overlap in their interiors.");
      }
    });
  }
}

class EdgePoints {
  private readonly orders: number[][];

  readonly points: Point3D[];

  constructor(points: Point3D[]) {
    this.points = points;
    this.orders = [0, 1, 2].map(axis =>
      points.map((_, index) => index).sort((a, b) => points[a][axis] - points[b][axis]));
  }

  private bound(axis: number, value: number, afterEquals: boolean): number {
    const order = this.orders[axis];
    let low = 0;
    let high = order.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const coordinate = this.points[order[mid]][axis];
      if (coordinate < value || (afterEquals && coordinate === value)) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  candidates(a: Point3D, b: Point3D, budget: BooleanBudget): number[] {
    const ranges = this.orders.map((_, axis) => [
      this.bound(axis, Math.min(a[axis], b[axis]), false),
      this.bound(axis, Math.max(a[axis], b[axis]), true),
    ]);
    const axis = ranges.reduce((best, [low, high], i) =>
      high - low < ranges[best][1] - ranges[best][0] ? i : best, 0);
    const [low, high] = ranges[axis];
    budget.work(1 + high - low);
    return this.orders[axis].slice(low, high);
  }
}

function conformEdges(boundary: number[], spatial: EdgePoints, exact: ExactPoint[], budget: BooleanBudget): number[] {
  const { points } = spatial;
  const conformed: number[] = [];
  for (let i = 0; i < boundary.length; i += 1) {
    const start = boundary[i];
    const end = boundary[(i + 1) % boundary.length];
    const a = points[start];
    const b = points[end];
    const directions = b.map((value, axis) => value - a[axis]);
    let axis = directions.reduce((best, value, index) =>
      Math.abs(value) > Math.abs(directions[best]) ? index : best, 0);
    if (directions[axis] === 0) {
      axis = [0, 1, 2].find(candidate => compareCoordinate(exact[start], exact[end], candidate) !== 0) ?? -1;
      if (axis < 0) throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Collapsed exact polygon edge.");
    }
    const direction = compareCoordinate(exact[end], exact[start], axis);
    const interior: number[] = [];
    for (const j of spatial.candidates(a, b, budget)) {
      if (j === start || j === end) continue;
      const point = points[j];
      if (point.some((value, k) => value < Math.min(a[k], b[k]) || value > Math.max(a[k], b[k]))) continue;
      if (compareCoordinate(exact[j], exact[start], axis) === direction &&
        compareCoordinate(exact[end], exact[j], axis) === direction &&
        collinear(exact[start], exact[end], exact[j])) interior.push(j);
    }
    interior.sort((x, y) => compareCoordinate(exact[x], exact[y], axis) * direction);
    conformed.push(boundary[i]);
    for (const index of interior) conformed.push(index);
  }
  return conformed;
}

type DirectedEdge = readonly [number, number];
type Region = { plane: Plane; loops: number[][] };
const edge = (a: number, b: number) => `${a}:${b}`;

/** Remove proven internal subdivisions of a coplanar region, including around holes. */
function planarRegion(
  polygons: readonly ConvexPolygon[], plane: Plane, exact: ExactPoint[],
  rounded: Point3D[], index: (point: ExactPoint) => number, budget: BooleanBudget,
): Region {
  const exposed = new Map<string, DirectedEdge>();
  const spatial = new EdgePoints(rounded);
  for (const polygon of polygons) {
    const boundary = conformEdges(polygon.vertices.map(vertex => index(polygonPosition(vertex))), spatial, exact, budget);
    for (let i = 0; i < boundary.length; i += 1) {
      const a = boundary[i];
      const b = boundary[(i + 1) % boundary.length];
      budget.work();
      if (exposed.has(edge(a, b))) throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Duplicate oriented planar edge.");
      if (!exposed.delete(edge(b, a))) exposed.set(edge(a, b), [a, b]);
    }
  }
  const next = new Map<number, number>();
  const incoming = new Set<number>();
  for (const [a, b] of exposed.values()) {
    if (next.has(a) || incoming.has(b)) {
      throw new CsgBooleanError("UNSUPPORTED_TOPOLOGY", "A planar boundary branches or touches itself at a vertex.");
    }
    next.set(a, b);
    incoming.add(b);
  }
  const loops: number[][] = [];
  for (const start of next.keys()) {
    const loop: number[] = [];
    let current = start;
    do {
      loop.push(current);
      const end = next.get(current);
      next.delete(current);
      if (end === undefined) throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Planar boundary is open.");
      current = end;
    } while (current !== start);
    const reduced = loop.filter((point, i) => !collinear(
      exact[loop[(i + loop.length - 1) % loop.length]], exact[point], exact[loop[(i + 1) % loop.length]],
    ));
    if (reduced.length < 3) throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Planar boundary has zero area.");
    loops.push(reduced);
  }
  return { plane, loops };
}

/** Peel triangles from the oriented region boundary. All loops, including holes, constrain each peel. */
function triangulate(region: Region, mesh: TriangleMesh, exact: ExactPoint[], budget: BooleanBudget): void {
  const { axis, facing } = planeProjection(region.plane);
  const front = new Map<string, DirectedEdge>();
  const projected = new Map(region.loops.flat().map(index => [index, project(mesh.vertices[index], axis)]));
  for (const loop of region.loops) {
    loop.forEach((a, i) => front.set(edge(a, loop[(i + 1) % loop.length]), [a, loop[(i + 1) % loop.length]]));
  }
  const turn = (a: number, b: number, c: number) => projectedSign(exact[a], exact[b], exact[c], axis) * facing;
  const intersects = (a: number, b: number, c: number, d: number) =>
    turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
  while (front.size) {
    const vertices = [...new Set([...front.values()].flat())];
    let found = false;
    for (const [a, b] of front.values()) {
      for (const c of vertices) {
        budget.work();
        if (c === a || c === b || turn(a, b, c) <= 0) continue;
        const [p, q, r] = [mesh.vertices[a], mesh.vertices[b], mesh.vertices[c]];
        if (orient2D(projected.get(a)!, projected.get(b)!, projected.get(c)!) !== facing ||
          isDegenerateTriangle(p, q, r)) continue;
        budget.work(vertices.length + front.size);
        // Vertices on a diagonal also block the ear, keeping required subdivisions intact.
        if (vertices.some(v => v !== a && v !== b && v !== c &&
          turn(a, b, v) >= 0 && turn(b, c, v) >= 0 && turn(c, a, v) >= 0)) continue;
        if ([...front.values()].some(([u, v]) => intersects(b, c, u, v) || intersects(c, a, u, v))) continue;
        if (front.has(edge(c, b)) || front.has(edge(a, c))) continue;
        front.delete(edge(a, b));
        if (!front.delete(edge(b, c))) front.set(edge(c, b), [c, b]);
        if (!front.delete(edge(c, a))) front.set(edge(a, c), [a, c]);
        mesh.triangles.push([a, b, c]);
        budget.fragments(1);
        found = true;
        break;
      }
      if (found) break;
    }
    if (!found) throw new CsgBooleanError("RECONSTRUCTION_FAILED", "Unable to triangulate the conformed planar region.");
  }
}

export function reconstructMesh(polygons: readonly ConvexPolygon[], budget: BooleanBudget, tolerance = 0): TriangleMesh {
  const mesh: TriangleMesh = { vertices: [], triangles: [] };
  if (!polygons.length) return mesh;
  rejectCoincidentFaces(polygons, budget);
  const groups = new Map<string, ConvexPolygon[]>();
  for (const polygon of polygons) {
    const key = exactPlaneEquation(polygon.plane).join(",");
    const group = groups.get(key);
    if (group) group.push(polygon);
    else groups.set(key, [polygon]);
  }
  const exact: ExactPoint[] = [];
  const planes: Plane[] = [];
  const indicesByPosition = new Map<string, number>();
  const roundedPositions = new Set<string>();
  const regions: Region[] = [];
  for (const group of groups.values()) {
    const temporary: ExactPoint[] = [];
    const rounded: Point3D[] = [];
    const indices = new Map<string, number>();
    for (const polygon of group) for (const vertex of polygon.vertices) {
      budget.work();
      const position = polygonPosition(vertex);
      budget.exact(bitWidth(position));
      const key = exactKey(position);
      if (!indices.has(key)) {
        indices.set(key, temporary.length);
        temporary.push(position);
        rounded.push([...vertex.point]);
      }
    }
    const region = planarRegion(group, group[0].plane, temporary, rounded, point => indices.get(exactKey(point))!, budget);
    regions.push({ plane: region.plane, loops: region.loops.map(loop => loop.map(local => {
      const position = temporary[local];
      const key = exactKey(position);
      const cached = indicesByPosition.get(key);
      if (cached !== undefined) return cached;
      const roundedKey = rounded[local].join(",");
      if (roundedPositions.has(roundedKey) || !withinRoundingError(position, rounded[local], tolerance)) {
        throw new CsgBooleanError("AMBIGUOUS_GEOMETRY", "Distinct or out-of-tolerance boundary points cannot be represented.");
      }
      const index = mesh.vertices.length;
      mesh.vertices.push(rounded[local]);
      exact.push(position);
      roundedPositions.add(roundedKey);
      indicesByPosition.set(key, index);
      return index;
    })) });
  }
  const spatial = new EdgePoints(mesh.vertices);
  for (const region of regions) {
    const before = mesh.triangles.length;
    const loops = region.loops.map(loop => conformEdges(loop, spatial, exact, budget));
    for (const loop of loops) for (const vertex of loop) {
      budget.work();
      if (classifyPointToPlane(region.plane, mesh.vertices[vertex], tolerance) !== "ON_PLANE") {
        throw new CsgBooleanError("AMBIGUOUS_GEOMETRY", "Rounded boundary vertex leaves its supporting plane tolerance.");
      }
    }
    triangulate({ plane: region.plane, loops }, mesh, exact, budget);
    for (let face = before; face < mesh.triangles.length; face += 1) planes.push(region.plane);
  }
  budget.work(mesh.vertices.length + mesh.triangles.length);
  const issues = validateMesh(mesh);
  const contact = issues.find(issue => issue.code === "NON_MANIFOLD_EDGE" || issue.code === "NON_MANIFOLD_VERTEX");
  if (contact && !issues.some(issue => issue.code === "BOUNDARY_EDGE")) {
    throw new CsgBooleanError("UNSUPPORTED_TOPOLOGY", `Boolean boundary is non-manifold: ${contact.message}`);
  }
  if (issues.length) {
    throw new CsgBooleanError("RECONSTRUCTION_FAILED", `${issues[0].code}: ${issues[0].message}`);
  }
  checkShells(mesh, budget, false, checkTriangleContacts(mesh, budget, false));
  rememberConstruction(mesh, { points: exact, planes });
  return mesh;
}
