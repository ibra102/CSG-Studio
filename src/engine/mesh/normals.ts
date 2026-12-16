import { crossComponentTolerance, requireSupportedCoordinates } from "../math/tolerance.ts";
import { cross, normalize, subtract } from "../math/vector3.ts";
import type { Point3D, Triangle, TriangleMesh, Vector3D } from "./types.ts";

export function hasValidVertexIndices(mesh: TriangleMesh, triangle: Triangle): boolean {
  if (!Array.isArray(triangle) || triangle.length !== 3) return false;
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
    throw new RangeError(`Triangle [${String(triangle)}] contains an invalid vertex index.`);
  }

  const [a, b, c] = triangle;
  return [mesh.vertices[a], mesh.vertices[b], mesh.vertices[c]];
}

export function getSupportedTriangleVertices(
  mesh: TriangleMesh,
  triangleIndex: number,
): [Point3D, Point3D, Point3D] {
  const triangle = mesh.triangles[triangleIndex];
  if (!triangle) {
    throw new RangeError(`Triangle index ${triangleIndex} does not exist.`);
  }
  const points = getTriangleVertices(mesh, triangle);
  points.forEach(requireSupportedCoordinates);
  return points;
}

/** Validate the cross product against an area-valued cancellation bound on each axis. */
export function isDegenerateCrossProduct(ab: Vector3D, ac: Vector3D, perpendicular: Vector3D): boolean {
  return (
    Math.abs(perpendicular[0]) <= crossComponentTolerance(ab[1] * ac[2], ab[2] * ac[1]) &&
    Math.abs(perpendicular[1]) <= crossComponentTolerance(ab[2] * ac[0], ab[0] * ac[2]) &&
    Math.abs(perpendicular[2]) <= crossComponentTolerance(ab[0] * ac[1], ab[1] * ac[0])
  );
}

export function calculateTriangleNormal(mesh: TriangleMesh, triangleIndex: number): Vector3D {
  const [a, b, c] = getSupportedTriangleVertices(mesh, triangleIndex);
  return normalize(cross(subtract(b, a), subtract(c, a)));
}

export function calculateFaceNormals(mesh: TriangleMesh): Vector3D[] {
  return mesh.triangles.map((_, triangleIndex) => calculateTriangleNormal(mesh, triangleIndex));
}

export function reverseTriangleWinding(triangle: Triangle): Triangle {
  const [a, b, c] = triangle;
  return [a, c, b];
}
