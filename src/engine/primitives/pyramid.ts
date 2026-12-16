import { requirePrimitiveDimension, requireSegmentCount } from "../math/tolerance.ts";
import type { Point3D, Triangle, TriangleMesh } from "../mesh/types.ts";

export function validatePyramidDimensions(baseSides: number, radius: number, height: number): void {
  requirePrimitiveDimension(radius, "Pyramid radius");
  requirePrimitiveDimension(height, "Pyramid height");
  requireSegmentCount(baseSides, 3, "Pyramid baseSides");
}

export function generatePyramidBaseVertices(
  baseSides: number,
  radius: number,
  height: number,
): Point3D[] {
  validatePyramidDimensions(baseSides, radius, height);
  const vertices: Point3D[] = [];
  const angleStep = (2 * Math.PI) / baseSides;
  const y = -height / 2;

  for (let i = 0; i < baseSides; i += 1) {
    const angle = i * angleStep;
    const x = radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    vertices.push([x, y, z]);
  }
  return vertices;
}

export function generatePyramidVertices(baseSides: number, radius: number, height: number): Point3D[] {
  const vertices = generatePyramidBaseVertices(baseSides, radius, height);
  vertices.push([0, -height / 2, 0]);
  vertices.push([0, height / 2, 0]);
  return vertices;
}

export function generatePyramidBaseTriangles(baseSides: number): Triangle[] {
  requireSegmentCount(baseSides, 3, "Pyramid baseSides");
  const triangles: Triangle[] = [];
  const baseCenterIndex = baseSides;
  for (let i = 0; i < baseSides; i += 1) {
    const next = (i + 1) % baseSides;
    triangles.push([baseCenterIndex, i, next]);
  }
  return triangles;
}

export function generatePyramidSideTriangles(baseSides: number): Triangle[] {
  requireSegmentCount(baseSides, 3, "Pyramid baseSides");
  const triangles: Triangle[] = [];
  const apexIndex = baseSides + 1;
  for (let i = 0; i < baseSides; i += 1) {
    const next = (i + 1) % baseSides;
    // The side traverses the shared perimeter edge from next back to i.
    triangles.push([i, apexIndex, next]);
  }
  return triangles;
}

export function pyramid(baseSides: number = 4, radius: number = 1, height: number = 2): TriangleMesh {
  const vertices = generatePyramidVertices(baseSides, radius, height);
  const base = generatePyramidBaseTriangles(baseSides);
  const sides = generatePyramidSideTriangles(baseSides);
  return { vertices, triangles: [...base, ...sides] };
}
