import { cross, length, subtract } from "../math/vector3.ts";
import { getTriangleVertices } from "./normals.ts";
import { countEdgeUsage } from "./topology.ts";
import type { TriangleMesh } from "./types.ts";

export function triangleArea(mesh: TriangleMesh, triangleIndex: number): number {
  const triangle = mesh.triangles[triangleIndex];
  if (!triangle) {
    throw new RangeError(`Triangle index ${triangleIndex} does not exist.`);
  }

  const [a, b, c] = getTriangleVertices(mesh, triangle);
  const ab = subtract(b, a);
  const ac = subtract(c, a);
  return length(cross(ab, ac)) / 2;
}

export function meshSurfaceArea(mesh: TriangleMesh): number {
  let area = 0;
  for (let triangleIndex = 0; triangleIndex < mesh.triangles.length; triangleIndex += 1) {
    area += triangleArea(mesh, triangleIndex);
  }
  return area;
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
