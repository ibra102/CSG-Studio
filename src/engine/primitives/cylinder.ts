import { triangulateQuad } from "../mesh/triangulation.ts";
import type { Point3D, Triangle, TriangleMesh } from "../mesh/types.ts";

export function validateCylinderDimensions(radius: number, height: number, radialSegments: number): void {
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError("Cylinder radius must be finite and greater than zero.");
  }
  if (!Number.isFinite(height) || height <= 0) {
    throw new RangeError("Cylinder height must be finite and greater than zero.");
  }
  if (!Number.isInteger(radialSegments) || radialSegments < 3) {
    throw new RangeError("Cylinder radialSegments must be an integer greater than or equal to 3.");
  }
}

export function generateCylinderVertices(radius: number, height: number, radialSegments: number): Point3D[] {
  const vertices: Point3D[] = [];
  const halfHeight = height / 2;

  for (let i = 0; i < radialSegments; i += 1) {
    const angle = (2 * Math.PI * i) / radialSegments;
    const x = radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    vertices.push([x, -halfHeight, z]);
  }

  for (let i = 0; i < radialSegments; i += 1) {
    const [x, , z] = vertices[i];
    vertices.push([x, halfHeight, z]);
  }

  vertices.push([0, -halfHeight, 0], [0, halfHeight, 0]);
  return vertices;
}

export function generateCylinderSideTriangles(radialSegments: number): Triangle[] {
  const triangles: Triangle[] = [];
  for (let i = 0; i < radialSegments; i += 1) {
    const next = (i + 1) % radialSegments;
    const bottomCurrent = i;
    const bottomNext = next;
    const topCurrent = radialSegments + i;
    const topNext = radialSegments + next;
    triangles.push(...triangulateQuad([bottomCurrent, topCurrent, topNext, bottomNext]));
  }
  return triangles;
}

export function generateCylinderBottomTriangles(radialSegments: number): Triangle[] {
  const triangles: Triangle[] = [];
  const bottomCenterIndex = 2 * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    const next = (i + 1) % radialSegments;
    triangles.push([bottomCenterIndex, i, next]);
  }
  return triangles;
}

export function generateCylinderTopTriangles(radialSegments: number): Triangle[] {
  const triangles: Triangle[] = [];
  const topCenterIndex = 2 * radialSegments + 1;
  for (let i = 0; i < radialSegments; i += 1) {
    const next = (i + 1) % radialSegments;
    triangles.push([topCenterIndex, radialSegments + next, radialSegments + i]);
  }
  return triangles;
}

export function cylinder(radius: number = 1, height: number = 2, radialSegments: number = 16): TriangleMesh {
  validateCylinderDimensions(radius, height, radialSegments);
  const vertices = generateCylinderVertices(radius, height, radialSegments);
  const sides = generateCylinderSideTriangles(radialSegments);
  const bottom = generateCylinderBottomTriangles(radialSegments);
  const top = generateCylinderTopTriangles(radialSegments);
  return { vertices, triangles: [...sides, ...bottom, ...top] };
}
