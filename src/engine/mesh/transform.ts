import { constructionOf, rememberConstruction } from "../csg/construction.ts";
import { exactPoint, roundPoint, transformExactPoint } from "../math/homogeneous.ts";
import { requireSupportedCoordinates } from "../math/tolerance.ts";
import {
  multiplyLinear, rotationX, rotationY, rotationZ,
  scaleTransform, transformOrientation, translationTransform,
} from "../math/affine.ts";
import type { AffineTransform, Matrix3 } from "../math/affine.ts";
import { cross, dot, normalize, subtract } from "../math/vector3.ts";
import { comparePointCoordinates, hasValidVertexIndices, isDegenerateTriangle, reverseTriangleWinding } from "./normals.ts";
import { hasMeshArrays } from "./types.ts";
import type { Point3D, ReadonlyTriangleMesh, Triangle, TriangleMesh, Vector3D } from "./types.ts";

export type RotationAxis = "x" | "y" | "z";

function checkTransformedFace(
  source: ReadonlyTriangleMesh,
  vertices: Point3D[],
  triangle: Readonly<Triangle>,
  linear: Matrix3,
  triangleIndex: number,
): void {
  const [i, j, k] = [...triangle].sort((a, b) => comparePointCoordinates(source.vertices[a], source.vertices[b]));
  const [a, b, c] = [source.vertices[i], source.vertices[j], source.vertices[k]];
  const [p, q, r] = [vertices[i], vertices[j], vertices[k]];
  if (isDegenerateTriangle(a, b, c)) {
    throw new RangeError(`Input triangle ${triangleIndex} has zero or numerically unresolved area.`);
  }
  if (isDegenerateTriangle(p, q, r)) {
    throw new RangeError(`Transformation makes triangle ${triangleIndex} degenerate or numerically unresolved.`);
  }

  // Compute the expected orientation in local edge space, where a large translation cannot erase detail.
  const expected = cross(multiplyLinear(linear, subtract(b, a)), multiplyLinear(linear, subtract(c, a)));
  const actual = cross(subtract(q, p), subtract(r, p));
  if (dot(normalize(expected), normalize(actual)) <= 0) {
    throw new RangeError(`Transformation cannot reliably preserve the orientation of triangle ${triangleIndex}.`);
  }
}

export function transformMesh(mesh: ReadonlyTriangleMesh, transform: AffineTransform): TriangleMesh {
  const orientation = transformOrientation(transform);
  if (!hasMeshArrays(mesh)) throw new RangeError("Mesh must contain vertex and triangle arrays.");

  const source = constructionOf(mesh);
  const points = Array.from(mesh.vertices, (point, index) => {
    requireSupportedCoordinates(point);
    return transformExactPoint(source?.points[index] ?? exactPoint(point), transform);
  });
  const originalVertexByPosition = new Map<string, number>();
  const vertices = Array.from(mesh.vertices, (point, index) => {
    const result = roundPoint(points[index]);
    requireSupportedCoordinates(result);
    const key = result.join(",");
    const previous = originalVertexByPosition.get(key);
    if (previous === undefined) {
      originalVertexByPosition.set(key, index);
    } else if (comparePointCoordinates(mesh.vertices[previous], point) !== 0) {
      throw new RangeError(`Transformation collapses distinct vertices ${previous} and ${index}.`);
    }
    return result;
  });

  const triangles = Array.from(mesh.triangles, (triangle, index): Triangle => {
    if (!hasValidVertexIndices(mesh, triangle)) {
      throw new RangeError(`Triangle ${index} contains an invalid vertex index.`);
    }
    const [a, b, c] = triangle;
    if (a === b || b === c || c === a) {
      throw new RangeError(`Triangle ${index} repeats a vertex index.`);
    }
    checkTransformedFace(mesh, vertices, triangle, transform.linear, index);
    return orientation === -1 ? reverseTriangleWinding(triangle) : [a, b, c];
  });
  const result = { vertices, triangles };
  rememberConstruction(result, { points, planes: [] });
  return result;
}

export function translateMesh(mesh: ReadonlyTriangleMesh, offset: Readonly<Vector3D>): TriangleMesh {
  return transformMesh(mesh, translationTransform(offset));
}

export function rotateMesh(
  mesh: ReadonlyTriangleMesh,
  axis: RotationAxis,
  radians: number,
  pivot?: Readonly<Point3D>,
): TriangleMesh {
  switch (axis) {
    case "x": return transformMesh(mesh, rotationX(radians, pivot));
    case "y": return transformMesh(mesh, rotationY(radians, pivot));
    case "z": return transformMesh(mesh, rotationZ(radians, pivot));
    default: throw new RangeError("Rotation axis must be x, y, or z.");
  }
}

export function scaleMesh(
  mesh: ReadonlyTriangleMesh,
  factors: number | Readonly<Vector3D>,
  pivot?: Readonly<Point3D>,
): TriangleMesh {
  return transformMesh(mesh, scaleTransform(factors, pivot));
}
