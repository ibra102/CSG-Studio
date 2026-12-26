import type { Point3D, Vector3D } from "../mesh/types.ts";
import { crossComponentTolerance, hasFiniteCoordinates, requireFinite, requireSupportedCoordinates } from "./tolerance.ts";
import { add, cross, dot, subtract } from "./vector3.ts";

/** Three rows, multiplied by a column vector. */
export type Matrix3 = readonly [Readonly<Vector3D>, Readonly<Vector3D>, Readonly<Vector3D>];

export type AffineTransform = {
  readonly linear: Matrix3;
  readonly translation: Readonly<Vector3D>;
};

const minimumReciprocalCondition = 64 * Number.EPSILON;

function rowSum([x, y, z]: Readonly<Vector3D>): number {
  return Math.abs(x) + Math.abs(y) + Math.abs(z);
}

/** The sign is used only after the scaled determinant clears the conditioning bound. */
export function transformOrientation(transform: AffineTransform): 1 | -1 {
  if (typeof transform !== "object" || transform === null || Array.isArray(transform) ||
    !Array.isArray(transform.linear) || transform.linear.length !== 3 ||
    !hasFiniteCoordinates(transform.linear[0]) || !hasFiniteCoordinates(transform.linear[1]) ||
    !hasFiniteCoordinates(transform.linear[2]) || !hasFiniteCoordinates(transform.translation)) {
    throw new RangeError("An affine transform requires a finite 3×3 matrix and translation vector.");
  }

  const [first, second, third] = transform.linear;
  const largest = Math.max(...first.map(Math.abs), ...second.map(Math.abs), ...third.map(Math.abs));
  if (largest === 0) throw new RangeError("Affine matrix is singular.");

  // Divide rather than multiplying by a reciprocal, which can overflow for subnormal scales.
  const a: Vector3D = [first[0] / largest, first[1] / largest, first[2] / largest];
  const b: Vector3D = [second[0] / largest, second[1] / largest, second[2] / largest];
  const c: Vector3D = [third[0] / largest, third[1] / largest, third[2] / largest];
  const cofactorA = cross(b, c);
  const cofactorB = cross(c, a);
  const cofactorC = cross(a, b);
  const determinant = dot(a, cofactorA);
  // Cofactor cancellation can make the computed adjugate itself unreliable on nearly rank-one inputs.
  const determinantRoundoff =
    Math.abs(a[0]) * crossComponentTolerance(b[1] * c[2], b[2] * c[1]) +
    Math.abs(a[1]) * crossComponentTolerance(b[2] * c[0], b[0] * c[2]) +
    Math.abs(a[2]) * crossComponentTolerance(b[0] * c[1], b[1] * c[0]);
  const matrixNorm = Math.max(rowSum(a), rowSum(b), rowSum(c));
  const adjugateNorm = Math.max(
    rowSum([cofactorA[0], cofactorB[0], cofactorC[0]]),
    rowSum([cofactorA[1], cofactorB[1], cofactorC[1]]),
    rowSum([cofactorA[2], cofactorB[2], cofactorC[2]]),
  );
  const conditionBound = minimumReciprocalCondition * matrixNorm * adjugateNorm;
  if (Math.abs(determinant) <= Math.max(conditionBound, determinantRoundoff)) {
    throw new RangeError("Affine matrix is singular or too ill-conditioned.");
  }
  return determinant < 0 ? -1 : 1;
}

export function multiplyLinear(matrix: Matrix3, vector: Readonly<Vector3D>): Vector3D {
  return [dot(matrix[0], vector), dot(matrix[1], vector), dot(matrix[2], vector)];
}

export function identityTransform(): AffineTransform {
  return { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
}

export function translationTransform(offset: Readonly<Vector3D>): AffineTransform {
  if (!hasFiniteCoordinates(offset)) throw new RangeError("Translation offset must be a finite three-vector.");
  return { linear: identityTransform().linear, translation: [...offset] };
}

function aroundPivot(linear: Matrix3, pivot?: Readonly<Point3D>): AffineTransform {
  if (pivot === undefined) return { linear, translation: [0, 0, 0] };
  requireSupportedCoordinates(pivot);
  return { linear, translation: subtract(pivot, multiplyLinear(linear, pivot)) };
}

function rotationTerms(radians: number): [number, number] {
  requireFinite(radians, "Rotation angle");
  return [Math.cos(radians), Math.sin(radians)];
}

export function rotationX(radians: number, pivot?: Readonly<Point3D>): AffineTransform {
  const [c, s] = rotationTerms(radians);
  return aroundPivot([[1, 0, 0], [0, c, -s], [0, s, c]], pivot);
}

export function rotationY(radians: number, pivot?: Readonly<Point3D>): AffineTransform {
  const [c, s] = rotationTerms(radians);
  return aroundPivot([[c, 0, s], [0, 1, 0], [-s, 0, c]], pivot);
}

export function rotationZ(radians: number, pivot?: Readonly<Point3D>): AffineTransform {
  const [c, s] = rotationTerms(radians);
  return aroundPivot([[c, -s, 0], [s, c, 0], [0, 0, 1]], pivot);
}

export function scaleTransform(
  factors: number | Readonly<Vector3D>,
  pivot?: Readonly<Point3D>,
): AffineTransform {
  const values = typeof factors === "number" ? [factors, factors, factors] : factors;
  if (!hasFiniteCoordinates(values)) throw new RangeError("Scale factors must be finite.");
  const [x, y, z] = values;
  const transform = aroundPivot([[x, 0, 0], [0, y, 0], [0, 0, z]], pivot);
  transformOrientation(transform);
  return transform;
}

/** Apply the arguments in order. An empty list composes to the identity. */
export function composeTransforms(...transforms: AffineTransform[]): AffineTransform {
  let result = identityTransform();
  for (const next of transforms) {
    transformOrientation(next);
    const [a, b, c] = result.linear;
    const columns: Matrix3 = [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
    const [first, second, third] = next.linear.map((row): Vector3D =>
      [dot(row, columns[0]), dot(row, columns[1]), dot(row, columns[2])]);
    result = {
      linear: [first, second, third],
      translation: add(multiplyLinear(next.linear, result.translation), next.translation),
    };
  }
  transformOrientation(result);
  return result;
}

export function applyAffine(point: Readonly<Point3D>, transform: AffineTransform): Point3D {
  requireSupportedCoordinates(point);
  const result = add(multiplyLinear(transform.linear, point), transform.translation);
  requireSupportedCoordinates(result);
  return result;
}

export function transformPoint(point: Readonly<Point3D>, transform: AffineTransform): Point3D {
  transformOrientation(transform);
  return applyAffine(point, transform);
}
