import {
  bitWidth, compareCoordinate, dominantAxis, evaluate, exactCrossing, exactPoint, planeThrough, projectedSign, samePoint,
} from "../math/homogeneous.ts";
import type { ExactPlane, ExactPoint } from "../math/homogeneous.ts";
import { boundingBoxesOverlap, getBoundingBox } from "../mesh/measurements.ts";
import type { BoundingBox } from "../mesh/measurements.ts";
import { getConnectedComponents } from "../mesh/topology.ts";
import type { Triangle, TriangleMesh } from "../mesh/types.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";

type Facet = {
  indices: Triangle;
  points: readonly [ExactPoint, ExactPoint, ExactPoint];
  equation: ExactPlane;
  bounds: BoundingBox;
  bits: number;
};

function strictlyOneSide(values: bigint[]): boolean {
  return values.every(value => value > 0n) || values.every(value => value < 0n);
}

function coplanarConflict(a: Facet, b: Facet, shared: number[]): boolean {
  const axis = dominantAxis(a.equation);
  const oriented = (facet: Facet, i: number, p: ExactPoint) =>
    projectedSign(facet.points[i], facet.points[(i + 1) % 3], p, axis) * (facet.equation[axis] > 0n ? 1 : -1);
  const separatesInterior = (first: Facet, second: Facet) =>
    first.points.some((_, i) => second.points.every(point => oriented(first, i, point) <= 0));
  if (!separatesInterior(a, b) && !separatesInterior(b, a)) return true;
  // With disjoint interiors, contact endpoints are vertices of at least one triangle.
  // Every such endpoint must be an intentionally shared mesh vertex.
  const unsharedContact = (first: Facet, second: Facet) =>
    first.points.some((point, i) => !shared.includes(first.indices[i]) &&
      second.points.every((_, edge) => oriented(second, edge, point) >= 0));
  return unsharedContact(a, b) || unsharedContact(b, a);
}

function planeSection(facet: Facet, values: bigint[]): ExactPoint[] {
  const section: ExactPoint[] = [];
  for (let i = 0; i < 3; i += 1) {
    const next = (i + 1) % 3;
    if (values[i] === 0n) section.push(facet.points[i]);
    else if ((values[i] < 0n && values[next] > 0n) || (values[i] > 0n && values[next] < 0n)) {
      section.push(exactCrossing(facet.points[i], facet.points[next], values[i], values[next]));
    }
  }
  return section;
}

function facetsConflict(a: Facet, b: Facet): boolean {
  const shared = a.indices.filter(index => b.indices.includes(index));
  const da = a.points.map(point => evaluate(b.equation, point));
  if (strictlyOneSide(da)) return false;
  if (da.every(value => value === 0n)) return coplanarConflict(a, b, shared);
  // Noncoplanar triangles with a shared edge can meet only on the line of that edge.
  if (shared.length === 2) return false;
  const db = b.points.map(point => evaluate(a.equation, point));
  if (strictlyOneSide(db)) return false;
  const first = planeSection(a, da);
  const second = planeSection(b, db);
  if (!first.length || !second.length) return false;
  const allowed = (point: ExactPoint) =>
    shared.some(index => samePoint(point, a.points[a.indices.indexOf(index)]));
  if (first.length === 1 && second.length === 1) {
    return samePoint(first[0], second[0]) && !allowed(first[0]);
  }
  const segment = first.length === 2 ? first : second;
  const axis = [0, 1, 2].find(i => compareCoordinate(segment[0], segment[1], i) !== 0)!;
  first.sort((x, y) => compareCoordinate(x, y, axis));
  second.sort((x, y) => compareCoordinate(x, y, axis));
  const low = compareCoordinate(first[0], second[0], axis) > 0 ? first[0] : second[0];
  const firstHigh = first.at(-1)!;
  const secondHigh = second.at(-1)!;
  const high = compareCoordinate(firstHigh, secondHigh, axis) < 0 ? firstHigh : secondHigh;
  const overlap = compareCoordinate(low, high, axis);
  return overlap < 0 || (overlap === 0 && !allowed(low));
}

function contains(shell: readonly Facet[], point: ExactPoint, budget: BooleanBudget): boolean {
  // Move beyond the coordinate cap on X. Different integer directions avoid edge and vertex hits.
  const step = (1n << 336n) * point[3];
  for (let attempt = 0n; attempt < 8n; attempt += 1n) {
    const end: ExactPoint = [
      point[0] + step, point[1] + step * attempt, point[2] + step * (attempt * attempt + 1n), point[3],
    ];
    let inside = false;
    let ambiguous = false;
    for (const face of shell) {
      budget.work(8);
      const startSide = evaluate(face.equation, point);
      const endSide = evaluate(face.equation, end);
      if (startSide === 0n && endSide === 0n) {
        ambiguous = true;
        break;
      }
      if (startSide === 0n || endSide === 0n || (startSide < 0n) === (endSide < 0n)) continue;
      budget.exact(face.bits + bitWidth(point) + bitWidth(end));
      const hit = exactCrossing(point, end, startSide, endSide);
      const axis = dominantAxis(face.equation);
      const facing = face.equation[axis] > 0n ? 1 : -1;
      const sides = face.points.map((a, i) => facing * projectedSign(a, face.points[(i + 1) % 3], hit, axis));
      if (sides.some(side => side < 0)) continue;
      if (sides.includes(0)) {
        ambiguous = true;
        break;
      }
      inside = !inside;
    }
    if (!ambiguous) return inside;
  }
  throw new CsgBooleanError("UNSUPPORTED_TOPOLOGY", "Could not determine shell nesting without an ambiguous ray contact.");
}

/** AABB rejection followed by exact planar or line-interval contact tests. */
export function checkTriangleContacts(
  mesh: TriangleMesh, budget: BooleanBudget, operand: boolean,
): number[] {
  const exact = mesh.vertices.map(exactPoint);
  const shell = new Uint32Array(mesh.triangles.length);
  const components = getConnectedComponents(mesh);
  components.forEach((faces, component) => faces.forEach(face => { shell[face] = component; }));
  const faces = mesh.triangles.map((indices): Facet => {
    budget.work(4);
    const [i, j, k] = indices;
    const points = [exact[i], exact[j], exact[k]] as const;
    let equation: ExactPlane;
    try {
      equation = planeThrough(...points);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new CsgBooleanError(operand ? "INVALID_OPERAND" : "RECONSTRUCTION_FAILED",
        "Triangle has no exact supporting plane.", { cause: error });
    }
    return {
      indices, points, equation, bits: bitWidth(equation) + Math.max(...points.map(bitWidth)),
      bounds: getBoundingBox({ vertices: [mesh.vertices[i], mesh.vertices[j], mesh.vertices[k]], triangles: [] })!,
    };
  });
  // Sweep on X to avoid spending narrow-phase work on separated pairs.
  const order = faces.map((_, i) => i).sort((a, b) => faces[a].bounds.min[0] - faces[b].bounds.min[0] || a - b);
  for (let i = 0; i < order.length; i += 1) {
    const first = order[i];
    const a = faces[first];
    for (let j = i + 1; j < order.length; j += 1) {
      const second = order[j];
      const b = faces[second];
      budget.work();
      if (b.bounds.min[0] > a.bounds.max[0]) break;
      if (!boundingBoxesOverlap(a.bounds, b.bounds)) continue;
      budget.work(20);
      budget.exact(a.bits + b.bits);
      if (!facetsConflict(a, b)) continue;
      const code = shell[first] !== shell[second] ? "UNSUPPORTED_TOPOLOGY" : operand ? "INVALID_OPERAND" : "RECONSTRUCTION_FAILED";
      throw new CsgBooleanError(code, `Triangles ${first} and ${second} have unintended geometric contact.`);
    }
  }
  const shells = components.map(component => {
    const shellFaces = component.map(face => faces[face]);
    const bounds = getBoundingBox({
      vertices: shellFaces.flatMap(face => [face.bounds.min, face.bounds.max]), triangles: [],
    })!;
    return { bounds, faces: shellFaces, representative: shellFaces[0].points[0] };
  });
  return shells.map((inner, i) => shells.reduce((depth, outer, j) => {
    budget.work();
    const couldContain = i !== j && outer.bounds.min.every((min, axis) =>
      min < inner.bounds.min[axis] && outer.bounds.max[axis] > inner.bounds.max[axis]);
    return couldContain && contains(outer.faces, inner.representative, budget) ? depth + 1 : depth;
  }, 0));
}
