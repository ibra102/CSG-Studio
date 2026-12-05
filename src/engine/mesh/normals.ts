import { cross, normalize, subtract } from "../math/vector3.ts";
import type { Point3D, Triangle, TriangleMesh, Vector3D } from "./types.ts";

export function hasValidVertexIndices(mesh: TriangleMesh, triangle: Triangle): boolean {
  const [a, b, c] = triangle;
  return [a, b, c].every((index) =>
    Number.isInteger(index) && index >= 0 && index < mesh.vertices.length &&
    mesh.vertices[index] !== undefined
  );
}

export function getTriangleVertices(
  mesh: TriangleMesh,
  triangle: Triangle,
): [Point3D, Point3D, Point3D] {
  if (!hasValidVertexIndices(mesh, triangle)) {
    throw new RangeError(`Triangle [${triangle.join(", ")}] contains an invalid vertex index.`);
  }

  const [a, b, c] = triangle;
  return [mesh.vertices[a], mesh.vertices[b], mesh.vertices[c]];
}

export function calculateTriangleNormal(mesh: TriangleMesh, triangleIndex: number): Vector3D {
  const triangle = mesh.triangles[triangleIndex];
  if (!triangle) {
    throw new RangeError(`Triangle index ${triangleIndex} does not exist.`);
  }

  const [a, b, c] = getTriangleVertices(mesh, triangle);
  const ab = subtract(b, a);
  const ac = subtract(c, a);
  const perpendicular = cross(ab, ac);
  return normalize(perpendicular);
}

export function calculateFaceNormals(mesh: TriangleMesh): Vector3D[] {
  return mesh.triangles.map((_, triangleIndex) => calculateTriangleNormal(mesh, triangleIndex));
}

export function reverseTriangleWinding(triangle: Triangle): Triangle {
  const [a, b, c] = triangle;
  return [a, c, b];
}
