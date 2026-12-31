import { rememberConstruction } from "../csg/construction.ts";
import { dyadic, times } from "../math/dyadic.ts";
import { exactPoint, integerCoefficients, roundPoint } from "../math/homogeneous.ts";
import type { ExactPoint } from "../math/homogeneous.ts";
import { circleDirection } from "./circle.ts";
import { requirePrimitiveDimension, requireSegmentCount } from "../math/tolerance.ts";
import { triangulateQuad } from "../mesh/triangulation.ts";
import type { Point3D, Triangle, TriangleMesh } from "../mesh/types.ts";

export function validateCylinderDimensions(radius: number, height: number, radialSegments: number): void {
  requirePrimitiveDimension(radius, "Cylinder radius");
  requirePrimitiveDimension(height, "Cylinder height");
  requireSegmentCount(radialSegments, 3, "Cylinder radialSegments");
}

export function generateCylinderVertices(radius: number, height: number, radialSegments: number): Point3D[] {
  return cylinderPoints(radius, height, radialSegments).map(roundPoint);
}

function cylinderPoints(radius: number, height: number, radialSegments: number): ExactPoint[] {
  validateCylinderDimensions(radius, height, radialSegments);
  const size = dyadic(radius);
  const one = dyadic(1);
  const halfHeight = height / 2;
  const ring = Array.from({ length: radialSegments }, (_, i) =>
    circleDirection(i, radialSegments).map(value => times(size, dyadic(value))));
  const points = [-halfHeight, halfHeight].flatMap(y => {
    const elevation = dyadic(y);
    return ring.map(([x, z]) => integerCoefficients(x, elevation, z, one));
  });
  points.push(exactPoint([0, -halfHeight, 0]), exactPoint([0, halfHeight, 0]));
  return points;
}

export function generateCylinderSideTriangles(radialSegments: number): Triangle[] {
  requireSegmentCount(radialSegments, 3, "Cylinder radialSegments");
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
  requireSegmentCount(radialSegments, 3, "Cylinder radialSegments");
  const triangles: Triangle[] = [];
  const bottomCenterIndex = 2 * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    const next = (i + 1) % radialSegments;
    triangles.push([bottomCenterIndex, i, next]);
  }
  return triangles;
}

export function generateCylinderTopTriangles(radialSegments: number): Triangle[] {
  requireSegmentCount(radialSegments, 3, "Cylinder radialSegments");
  const triangles: Triangle[] = [];
  const topCenterIndex = 2 * radialSegments + 1;
  for (let i = 0; i < radialSegments; i += 1) {
    const next = (i + 1) % radialSegments;
    triangles.push([topCenterIndex, radialSegments + next, radialSegments + i]);
  }
  return triangles;
}

export function cylinder(radius: number = 1, height: number = 2, radialSegments: number = 16): TriangleMesh {
  const points = cylinderPoints(radius, height, radialSegments);
  const vertices = points.map(roundPoint);
  const sides = generateCylinderSideTriangles(radialSegments);
  const bottom = generateCylinderBottomTriangles(radialSegments);
  const top = generateCylinderTopTriangles(radialSegments);
  const mesh = { vertices, triangles: [...sides, ...bottom, ...top] };
  rememberConstruction(mesh, { points, planes: [] });
  return mesh;
}
