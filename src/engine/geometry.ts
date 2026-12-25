import { cube, cuboid as createCuboid } from "./primitives/cuboid.ts";
import { pyramid as createPyramid } from "./primitives/pyramid.ts";
import { sphere as createSphere } from "./primitives/sphere.ts";
import type { TriangleMesh } from "./mesh/types.ts";

export { difference, intersection, union } from "./csg/boolean.ts";
export { CsgBooleanError } from "./csg/budget.ts";
export type { BooleanErrorCode, BooleanOptions } from "./csg/budget.ts";

export type {
  Edge,
  MeshValidationIssue,
  Point3D,
  Quad,
  ReadonlyTriangleMesh,
  Triangle,
  TriangleMesh,
  Vector3D,
} from "./mesh/types.ts";

export { add, arePointsNear, cross, dot, length, normalize, pointDistance, scale, subtract } from "./math/vector3.ts";
export type { Sign } from "./math/dyadic.ts";
export type { Point2D } from "./math/predicates.ts";
export { orient2D, orient3D } from "./math/predicates.ts";
export type { Plane, PlaneSide, SegmentPlaneIntersection } from "./math/plane.ts";
export { classifyPointToPlane, intersectSegmentPlane, planeFromPoints, reversePlane, signedPlaneDistance } from "./math/plane.ts";
export type { ConvexPolygon, PolygonSplit, PolygonSplitContext, PolygonVertex } from "./mesh/polygon.ts";
export { createConvexPolygon, createPolygonSplitContext, createPolygonVertex, splitConvexPolygon } from "./mesh/polygon.ts";
export type { AffineTransform, Matrix3 } from "./math/affine.ts";
export {
  composeTransforms, identityTransform, rotationX, rotationY, rotationZ, scaleTransform,
  transformPoint, translationTransform,
} from "./math/affine.ts";
export {
  MAX_ABSOLUTE_COORDINATE,
  MAX_PRIMITIVE_DIMENSION,
  MAX_RADIAL_SEGMENTS,
  MAX_SPHERE_TRIANGLES,
  MIN_PRIMITIVE_DIMENSION,
} from "./math/tolerance.ts";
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
  getBoundaryEdges,
  getConnectedComponents,
  getEdgeIncidence,
  getInconsistentWindingEdges,
  getNonManifoldEdges,
  getNonManifoldVertices,
  getTriangleAdjacency,
  getTriangleEdges,
  getVertexAdjacency,
  getVertexTriangleIncidence,
  hasClosedEdgeConnectivity,
  hasConsistentWinding,
} from "./mesh/topology.ts";
export type { EdgeIncidence, EdgeUse } from "./mesh/topology.ts";
export type { BoundingBox } from "./mesh/measurements.ts";
export {
  boundingBoxContainsPoint,
  boundingBoxesOverlap,
  eulerCharacteristic,
  getBoundingBox,
  meshSignedVolume,
  meshSurfaceArea,
  triangleArea,
} from "./mesh/measurements.ts";
export { validateMesh } from "./mesh/validation.ts";
export type { RotationAxis } from "./mesh/transform.ts";
export { rotateMesh, scaleMesh, transformMesh, translateMesh } from "./mesh/transform.ts";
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
    if (widthOrOptions === null) {
      throw new RangeError("Cuboid requires a width or an options object.");
    }
    const { width = 2, height: optionHeight = 2, depth: optionDepth = 2 } = widthOrOptions;
    return createCuboid(width, optionHeight, optionDepth);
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
    const { baseSides = 4, radius = 1, height = 2 } = baseSidesOrOptions;
    return createPyramid(baseSides, radius, height);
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
    if (radiusOrOptions === null) {
      throw new RangeError("Sphere requires a radius or an options object.");
    }
    const { radius = 1, widthSegments = 16, heightSegments = 8 } = radiusOrOptions;
    return createSphere(radius, widthSegments, heightSegments);
  }
  return createSphere(radiusOrOptions, widthSegments, heightSegments);
}
