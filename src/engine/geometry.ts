import { cube, cuboid as createCuboid } from "./primitives/cuboid.ts";
import type { Point3D, Triangle, TriangleMesh } from "./mesh/types.ts";

export type {
  Edge,
  MeshValidationIssue,
  Point3D,
  Quad,
  Triangle,
  TriangleMesh,
  Vector3D,
} from "./mesh/types.ts";

export { add, cross, dot, length, normalize, scale, subtract } from "./math/vector3.ts";
export { triangulateFaces, triangulateQuad } from "./mesh/triangulation.ts";
export {
  calculateFaceNormals,
  calculateFaceNormals as getFaceNormals,
  calculateTriangleNormal,
  calculateTriangleNormal as triangleNormal,
  getTriangleVertices,
  reverseTriangleWinding,
} from "./mesh/normals.ts";
export {
  countEdgeUsage,
  edgeKey,
  getTriangleEdges,
  hasClosedEdgeConnectivity,
} from "./mesh/topology.ts";
export { eulerCharacteristic, meshSurfaceArea, triangleArea } from "./mesh/measurements.ts";
export { validateMesh } from "./mesh/validation.ts";
export { generateCuboidFaces, generateCuboidVertices, validateDimensions } from "./primitives/cuboid.ts";
export { cube };

export type CuboidOptions = {
  width?: number;
  height?: number;
  depth?: number;
};

export function cuboid(widthOrOptions: number | CuboidOptions = 2, height = 2, depth = 2): TriangleMesh {
  if (typeof widthOrOptions === "object") {
    return createCuboid(widthOrOptions.width ?? 2, widthOrOptions.height ?? 2, widthOrOptions.depth ?? 2);
  }

  return createCuboid(widthOrOptions, height, depth);
}

export const { vertices: cubeVertices, triangles: cubeTriangles } = cube();

// The existing demo imports these primitives through this entry point.
export type PyramidOptions = {
  baseSides?: number;
  radius?: number;
  height?: number;
};

export type SphereOptions = {
  radius?: number;
  widthSegments?: number;
  heightSegments?: number;
};

export function pyramid(options: PyramidOptions = {}): TriangleMesh {
  const baseSides = options.baseSides ?? 4;
  const radius = options.radius ?? 1;
  const height = options.height ?? 2;

  if (!Number.isInteger(baseSides) || baseSides < 3) {
    throw new RangeError("Pyramid baseSides must be an integer greater than or equal to 3.");
  }
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError("Pyramid radius must be finite and greater than zero.");
  }
  if (!Number.isFinite(height) || height <= 0) {
    throw new RangeError("Pyramid height must be finite and greater than zero.");
  }

  const vertices: Point3D[] = [];
  for (let index = 0; index < baseSides; index += 1) {
    const angle = (index / baseSides) * Math.PI * 2;
    vertices.push([Math.cos(angle) * radius, -height / 2, Math.sin(angle) * radius]);
  }

  const baseCenterIndex = vertices.length;
  vertices.push([0, -height / 2, 0]);
  const apexIndex = vertices.length;
  vertices.push([0, height / 2, 0]);

  const triangles: Triangle[] = [];
  for (let index = 0; index < baseSides; index += 1) {
    const next = (index + 1) % baseSides;
    triangles.push([baseCenterIndex, index, next]);
    triangles.push([index, apexIndex, next]);
  }

  return { vertices, triangles };
}

export function sphere(options: SphereOptions = {}): TriangleMesh {
  const radius = options.radius ?? 1;
  const widthSegments = options.widthSegments ?? 16;
  const heightSegments = options.heightSegments ?? 8;

  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError("Sphere radius must be finite and greater than zero.");
  }
  if (!Number.isInteger(widthSegments) || widthSegments < 3) {
    throw new RangeError("Sphere widthSegments must be an integer greater than or equal to 3.");
  }
  if (!Number.isInteger(heightSegments) || heightSegments < 2) {
    throw new RangeError("Sphere heightSegments must be an integer greater than or equal to 2.");
  }

  const vertices: Point3D[] = [];
  for (let row = 0; row <= heightSegments; row += 1) {
    const phi = (row / heightSegments) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let column = 0; column < widthSegments; column += 1) {
      const theta = (column / widthSegments) * Math.PI * 2;
      vertices.push([
        radius * sinPhi * Math.cos(theta),
        radius * cosPhi,
        radius * sinPhi * Math.sin(theta),
      ]);
    }
  }

  const indexAt = (row: number, column: number) => row * widthSegments + (column % widthSegments);
  const triangles: Triangle[] = [];

  for (let row = 0; row < heightSegments; row += 1) {
    for (let column = 0; column < widthSegments; column += 1) {
      const topLeft = indexAt(row, column);
      const topRight = indexAt(row, column + 1);
      const bottomLeft = indexAt(row + 1, column);
      const bottomRight = indexAt(row + 1, column + 1);

      if (row > 0) triangles.push([topLeft, topRight, bottomRight]);
      if (row < heightSegments - 1) triangles.push([topLeft, bottomRight, bottomLeft]);
    }
  }

  return { vertices, triangles };
}
