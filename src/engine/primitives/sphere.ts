import { rememberConstruction } from "../csg/construction.ts";
import { dyadic, times } from "../math/dyadic.ts";
import { exactPoint, integerCoefficients, roundPoint } from "../math/homogeneous.ts";
import type { ExactPoint } from "../math/homogeneous.ts";
import { circleDirection } from "./circle.ts";
import { MAX_SPHERE_TRIANGLES, requirePrimitiveDimension, requireSegmentCount } from "../math/tolerance.ts";
import { triangulateQuad } from "../mesh/triangulation.ts";
import type { Point3D, Triangle, TriangleMesh } from "../mesh/types.ts";

export function validateSphereDimensions(radius: number, widthSegments: number, heightSegments: number): void {
  requirePrimitiveDimension(radius, "Sphere radius");
  validateSphereSegments(widthSegments, heightSegments);
}

function validateSphereSegments(widthSegments: number, heightSegments: number): void {
  requireSegmentCount(widthSegments, 3, "Sphere widthSegments");
  requireSegmentCount(heightSegments, 2, "Sphere heightSegments");
  if (2 * widthSegments * (heightSegments - 1) > MAX_SPHERE_TRIANGLES) {
    throw new RangeError(`Sphere tessellation exceeds the ${MAX_SPHERE_TRIANGLES} triangle limit.`);
  }
}

export function generateSphereVertices(radius: number, widthSegments: number, heightSegments: number): Point3D[] {
  return spherePoints(radius, widthSegments, heightSegments).map(roundPoint);
}

function spherePoints(radius: number, widthSegments: number, heightSegments: number): ExactPoint[] {
  validateSphereDimensions(radius, widthSegments, heightSegments);
  const size = dyadic(radius);
  const one = dyadic(1);
  const directions = Array.from({ length: widthSegments }, (_, column) =>
    circleDirection(column, widthSegments).map(dyadic));
  const points = [exactPoint([0, radius, 0])];
  for (let row = 1; row < heightSegments; row += 1) {
    const [cos, sin] = circleDirection(row, 2 * heightSegments);
    const ring = times(size, dyadic(sin));
    const y = times(size, dyadic(cos));
    // The two triangles of a latitude cell share one exact plane.
    for (const [x, z] of directions) points.push(integerCoefficients(times(ring, x), y, times(ring, z), one));
  }
  points.push(exactPoint([0, -radius, 0]));
  return points;
}

function getSphereRingVertexIndex(row: number, column: number, widthSegments: number): number {
  const wrappedColumn = ((column % widthSegments) + widthSegments) % widthSegments;
  return 1 + (row - 1) * widthSegments + wrappedColumn;
}

export function generateSphereTriangles(widthSegments: number, heightSegments: number): Triangle[] {
  validateSphereSegments(widthSegments, heightSegments);
  const triangles: Triangle[] = [];
  const northPoleIndex = 0;
  const lastRing = heightSegments - 1;
  const southPoleIndex = 1 + widthSegments * lastRing;

  for (let column = 0; column < widthSegments; column += 1) {
    const current = getSphereRingVertexIndex(1, column, widthSegments);
    const next = getSphereRingVertexIndex(1, column + 1, widthSegments);
    triangles.push([northPoleIndex, next, current]);
  }

  for (let row = 1; row < lastRing; row += 1) {
    for (let column = 0; column < widthSegments; column += 1) {
      const topLeft = getSphereRingVertexIndex(row, column, widthSegments);
      const topRight = getSphereRingVertexIndex(row, column + 1, widthSegments);
      const bottomLeft = getSphereRingVertexIndex(row + 1, column, widthSegments);
      const bottomRight = getSphereRingVertexIndex(row + 1, column + 1, widthSegments);
      triangles.push(...triangulateQuad([topLeft, topRight, bottomRight, bottomLeft]));
    }
  }

  for (let column = 0; column < widthSegments; column += 1) {
    const current = getSphereRingVertexIndex(lastRing, column, widthSegments);
    const next = getSphereRingVertexIndex(lastRing, column + 1, widthSegments);
    triangles.push([southPoleIndex, current, next]);
  }
  return triangles;
}

export function sphere(radius: number = 1, widthSegments: number = 16, heightSegments: number = 8): TriangleMesh {
  const points = spherePoints(radius, widthSegments, heightSegments);
  const vertices = points.map(roundPoint);
  const triangles = generateSphereTriangles(widthSegments, heightSegments);
  const mesh = { vertices, triangles };
  rememberConstruction(mesh, { points, planes: [] });
  return mesh;
}
