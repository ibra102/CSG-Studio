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
  validateSphereDimensions(radius, widthSegments, heightSegments);
  const vertices: Point3D[] = [[0, radius, 0]];
  for (let row = 1; row < heightSegments; row += 1) {
    const phi = (row / heightSegments) * Math.PI;
    const ringRadius = radius * Math.sin(phi);
    const y = radius * Math.cos(phi);
    for (let column = 0; column < widthSegments; column += 1) {
      const theta = (column / widthSegments) * 2 * Math.PI;
      vertices.push([ringRadius * Math.cos(theta), y, ringRadius * Math.sin(theta)]);
    }
  }
  vertices.push([0, -radius, 0]);
  return vertices;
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
  const vertices = generateSphereVertices(radius, widthSegments, heightSegments);
  const triangles = generateSphereTriangles(widthSegments, heightSegments);
  return { vertices, triangles };
}
