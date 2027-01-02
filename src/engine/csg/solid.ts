import { dyadic, plus, sign } from "../math/dyadic.ts";
import { unorientedNormalKey } from "../math/homogeneous.ts";
import { classifyPointToPlane, coplanarFacing, exactPlaneEquation, planeFromExactPoints } from "../math/plane.ts";
import { exactCross, exactDifference, exactDot } from "../math/predicates.ts";
import type { BoundingBox } from "../mesh/measurements.ts";
import { createConvexPolygon, createIndexedPolygonVertex, createSupportedPolygon, polygonPosition, projectedInteriorsOverlap } from "../mesh/polygon.ts";
import type { ConvexPolygon, PolygonVertex } from "../mesh/polygon.ts";
import { getConnectedComponents } from "../mesh/topology.ts";
import { hasMeshArrays } from "../mesh/types.ts";
import type { Point3D, ReadonlyTriangleMesh, Triangle, TriangleMesh } from "../mesh/types.ts";
import { validateMesh } from "../mesh/validation.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";
import type { BooleanErrorCode } from "./budget.ts";
import { constructionOf, rememberConstruction } from "./construction.ts";
import { checkTriangleContacts } from "./contact.ts";

export function boundsOf(points: Iterable<Readonly<Point3D>>): BoundingBox {
  const min: Point3D = [Infinity, Infinity, Infinity];
  const max: Point3D = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min, max };
}

export function copyMesh(mesh: ReadonlyTriangleMesh): TriangleMesh {
  const copy: TriangleMesh = { vertices: mesh.vertices.map(point => [...point]), triangles: mesh.triangles.map(face => [...face]) };
  const construction = constructionOf(mesh);
  if (construction) rememberConstruction(copy, construction);
  return copy;
}

export function checkShells(mesh: TriangleMesh, budget: BooleanBudget, operand: boolean, depths: readonly number[]): void {
  if (!mesh.triangles.length) return;
  const invalidOrientation: BooleanErrorCode = operand ? "INVALID_OPERAND" : "RECONSTRUCTION_FAILED";
  let total = dyadic(0);
  getConnectedComponents(mesh).forEach((component, shell) => {
    const reference = mesh.vertices[mesh.triangles[component[0]][0]];
    let volume = dyadic(0);
    for (const index of component) {
      budget.work();
      const [a, b, c] = mesh.triangles[index].map(vertex => mesh.vertices[vertex]);
      volume = plus(volume, exactDot(exactDifference(a, reference), exactCross(
        exactDifference(b, reference), exactDifference(c, reference),
      )));
    }
    const expected = depths[shell] % 2 === 0 ? 1 : -1;
    if (sign(volume) !== expected) {
      throw new CsgBooleanError(invalidOrientation, "Shell signed volume disagrees with its nesting orientation.");
    }
    total = plus(total, volume);
  });
  if (sign(total) !== 1) throw new CsgBooleanError(invalidOrientation, "Solid must have positive total orientation.");
}

export type PreparedOperand = { mesh: TriangleMesh; bounds: BoundingBox | null };

export function prepareOperand(mesh: ReadonlyTriangleMesh, name: string, budget: BooleanBudget): PreparedOperand {
  if (!hasMeshArrays(mesh)) throw new CsgBooleanError("INVALID_OPERAND", `${name} must be an indexed triangle mesh.`);
  budget.work(mesh.vertices.length + mesh.triangles.length);
  const issues = validateMesh(mesh);
  if (issues.length) throw new CsgBooleanError("INVALID_OPERAND", `${name}: ${issues[0].code}: ${issues[0].message}`);
  if (!mesh.triangles.length && mesh.vertices.length) {
    throw new CsgBooleanError("INVALID_OPERAND", `${name} has vertices but no solid boundary.`);
  }
  const copy = copyMesh(mesh);
  checkShells(copy, budget, true, checkTriangleContacts(copy, budget, true));
  const referenced = new Set(copy.triangles.flat());
  return { mesh: copy, bounds: referenced.size ? boundsOf([...referenced].map(index => copy.vertices[index])) : null };
}

export function meshPolygons(mesh: TriangleMesh, budget: BooleanBudget): ConvexPolygon[] {
  const handles = new Map<number, PolygonVertex>();
  const operand = Object.freeze({});
  const construction = constructionOf(mesh);
  budget.fragments(mesh.triangles.length);
  try {
    return mesh.triangles.map((triangle: Triangle, face: number) => {
      budget.work(9);
      const vertices = triangle.map(index => {
        let handle = handles.get(index);
        if (!handle) {
          handle = createIndexedPolygonVertex(mesh.vertices[index], operand, index, construction?.points[index]);
          handles.set(index, handle);
        }
        return handle;
      });
      const support = construction?.planes[face] ?? (construction && planeFromExactPoints(
        polygonPosition(vertices[0]), polygonPosition(vertices[1]), polygonPosition(vertices[2]),
      ));
      return support ? createSupportedPolygon(vertices, support) : createConvexPolygon(vertices);
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new CsgBooleanError("INVALID_OPERAND", `Cannot form operand polygon: ${error.message}`, { cause: error });
  }
}

/** A cut plane extending beyond its facet does not make a real gap ambiguous. */
export function rejectAmbiguousSupports(
  first: readonly ConvexPolygon[], second: readonly ConvexPolygon[], tolerance: number, budget: BooleanBudget,
): void {
  if (tolerance === 0) return;
  const groups = new Map<string, ConvexPolygon[]>();
  for (const polygon of first) {
    budget.work();
    const key = unorientedNormalKey(exactPlaneEquation(polygon.plane));
    const group = groups.get(key);
    if (group) group.push(polygon);
    else groups.set(key, [polygon]);
  }
  for (const polygon of second) {
    budget.work();
    const key = unorientedNormalKey(exactPlaneEquation(polygon.plane));
    for (const candidate of groups.get(key) ?? []) {
      budget.work();
      if (coplanarFacing(candidate.plane, polygon.plane) ||
        !polygon.vertices.every(vertex => classifyPointToPlane(candidate.plane, vertex.point, tolerance) === "ON_PLANE")) {
        continue;
      }
      budget.work(2 * candidate.vertices.length * polygon.vertices.length);
      if (projectedInteriorsOverlap(candidate, polygon)) {
        throw new CsgBooleanError("AMBIGUOUS_GEOMETRY", "Distinct supporting planes fall within the cut tolerance.");
      }
    }
  }
}
