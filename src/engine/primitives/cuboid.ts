import { triangulateFaces } from "../mesh/triangulation.ts";
import type { Point3D, Quad, TriangleMesh } from "../mesh/types.ts";

export function validateDimensions(width: number, height: number, depth: number): void {
  for (const [name, dimension] of Object.entries({ width, height, depth })) {
    if (!Number.isFinite(dimension) || dimension <= 0) {
      throw new RangeError(`Cuboid ${name} must be finite and greater than zero.`);
    }
  }
}

export function generateCuboidVertices(width: number, height: number, depth: number): Point3D[] {
  const x = width / 2;
  const y = height / 2;
  const z = depth / 2;

  return [
    [-x, -y, -z],
    [x, -y, -z],
    [x, y, -z],
    [-x, y, -z],
    [-x, -y, z],
    [x, -y, z],
    [x, y, z],
    [-x, y, z],
  ];
}

export function generateCuboidFaces(): Quad[] {
  return [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [3, 7, 6, 2],
    [0, 4, 7, 3],
    [1, 2, 6, 5],
  ];
}

export function cuboid(width: number = 2, height: number = 2, depth: number = 2): TriangleMesh {
  validateDimensions(width, height, depth);
  const vertices = generateCuboidVertices(width, height, depth);
  const faces = generateCuboidFaces();
  const triangles = triangulateFaces(faces);
  return { vertices, triangles };
}

export function cube(size: number = 2): TriangleMesh {
  return cuboid(size, size, size);
}
