import { requireFinite, requireSupportedCoordinates } from "../math/tolerance.ts";
import { cross, dot, length, subtract } from "../math/vector3.ts";
import { getSupportedTriangleVertices } from "./normals.ts";
import { countEdgeUsage, getConnectedComponents } from "./topology.ts";
import type { Point3D, TriangleMesh, Vector3D } from "./types.ts";

export type BoundingBox = {
  min: Vector3D;
  max: Vector3D;
};

export function boundingBoxesOverlap(a: BoundingBox | null, b: BoundingBox | null): boolean {
  return a !== null && b !== null && a.min.every((min, i) => min <= b.max[i] && b.min[i] <= a.max[i]);
}

export function boundingBoxContainsPoint(box: BoundingBox | null, point: Readonly<Point3D>): boolean {
  requireSupportedCoordinates(point);
  return box !== null && box.min.every((min, i) => min <= point[i] && point[i] <= box.max[i]);
}

/** Bounds include every stored vertex. A mesh with no vertices has no bounds. */
export function getBoundingBox(mesh: TriangleMesh): BoundingBox | null {
  if (mesh.vertices.length === 0) return null;
  const min: Vector3D = [Infinity, Infinity, Infinity];
  const max: Vector3D = [-Infinity, -Infinity, -Infinity];
  for (const point of mesh.vertices) {
    requireSupportedCoordinates(point);
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min, max };
}

export function triangleArea(mesh: TriangleMesh, triangleIndex: number): number {
  const [a, b, c] = getSupportedTriangleVertices(mesh, triangleIndex);
  return length(cross(subtract(b, a), subtract(c, a))) / 2;
}

export function meshSurfaceArea(mesh: TriangleMesh): number {
  let area = 0;
  for (let triangleIndex = 0; triangleIndex < mesh.triangles.length; triangleIndex += 1) {
    area += triangleArea(mesh, triangleIndex);
  }
  return requireFinite(area, "Mesh surface area");
}

/**
 * Sum oriented tetrahedra about a local reference on each edge-connected component.
 * The result represents solid volume only for closed, appropriately oriented surfaces.
 */
export function meshSignedVolume(mesh: TriangleMesh): number {
  // Check the referenced data before constructing connectivity for the integral.
  for (const triangleIndex of mesh.triangles.keys()) {
    getSupportedTriangleVertices(mesh, triangleIndex);
  }

  let sum = 0;
  let correction = 0;
  for (const component of getConnectedComponents(mesh)) {
    const reference = mesh.vertices[mesh.triangles[component[0]][0]];
    for (const triangleIndex of component) {
      const [a, b, c] = mesh.triangles[triangleIndex];
      const point = mesh.vertices[a];
      const ar = subtract(point, reference);
      // The determinant is unchanged when its first vector is subtracted from the other two.
      const ab = subtract(mesh.vertices[b], point);
      const ac = subtract(mesh.vertices[c], point);
      const term = dot(ar, cross(ab, ac));
      // Neumaier summation retains low-order contributions despite cancellation.
      const next = sum + term;
      correction += Math.abs(sum) >= Math.abs(term) ? (sum - next) + term : (term - next) + sum;
      sum = next;
    }
  }
  return requireFinite((sum + correction) / 6, "Mesh signed volume");
}

export function eulerCharacteristic(mesh: TriangleMesh): number {
  const referencedVertices = new Set<number>();
  for (const triangle of mesh.triangles) {
    for (const vertexIndex of triangle) {
      referencedVertices.add(vertexIndex);
    }
  }

  return referencedVertices.size - countEdgeUsage(mesh).size + mesh.triangles.length;
}
