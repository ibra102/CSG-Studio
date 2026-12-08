import { cube, cuboid as createCuboid } from "./primitives/cuboid.ts";
import { pyramid as createPyramid } from "./primitives/pyramid.ts";
import { sphere as createSphere } from "./primitives/sphere.ts";
import type { TriangleMesh } from "./mesh/types.ts";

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
export { cone } from "./primitives/cone.ts";
export { generateCuboidFaces, generateCuboidVertices, validateDimensions } from "./primitives/cuboid.ts";
export {
  cylinder,
  generateCylinderBottomTriangles,
  generateCylinderSideTriangles,
  generateCylinderTopTriangles,
  generateCylinderVertices,
  validateCylinderDimensions,
} from "./primitives/cylinder.ts";
export {
  generatePyramidBaseTriangles,
  generatePyramidBaseVertices,
  generatePyramidSideTriangles,
  generatePyramidVertices,
  validatePyramidDimensions,
} from "./primitives/pyramid.ts";
export { cube };
export { generateSphereTriangles, generateSphereVertices, validateSphereDimensions } from "./primitives/sphere.ts";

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

export function pyramid(baseSides?: number, radius?: number, height?: number): TriangleMesh;
export function pyramid(options?: PyramidOptions): TriangleMesh;
export function pyramid(
  baseSidesOrOptions: number | PyramidOptions = 4,
  radius?: number,
  height?: number,
): TriangleMesh {
  if (typeof baseSidesOrOptions === "object") {
    if (baseSidesOrOptions === null) {
      throw new RangeError("Pyramid requires a base side count or an options object.");
    }
    const { baseSides, radius, height } = baseSidesOrOptions;
    return createPyramid(baseSides ?? 4, radius ?? 1, height ?? 2);
  }
  return createPyramid(baseSidesOrOptions, radius, height);
}

export function sphere(radius?: number, widthSegments?: number, heightSegments?: number): TriangleMesh;
export function sphere(options?: SphereOptions): TriangleMesh;
export function sphere(
  radiusOrOptions: number | SphereOptions = 1,
  widthSegments?: number,
  heightSegments?: number,
): TriangleMesh {
  if (typeof radiusOrOptions === "object") {
    const options = radiusOrOptions;
    return createSphere(options.radius ?? 1, options.widthSegments ?? 16, options.heightSegments ?? 8);
  }
  return createSphere(radiusOrOptions, widthSegments, heightSegments);
}
