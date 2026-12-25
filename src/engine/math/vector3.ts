import type { Point3D, Vector3D } from "../mesh/types.ts";
import { hasFiniteCoordinates, requireFinite, requireSupportedCoordinates } from "./tolerance.ts";

function finiteVector(x: number, y: number, z: number): Vector3D {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new RangeError("Vector result must have finite coordinates.");
  }
  return [x, y, z];
}

export function add(a: Readonly<Point3D>, b: Readonly<Point3D>): Point3D {
  return finiteVector(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
}

export function subtract(a: Readonly<Point3D>, b: Readonly<Point3D>): Vector3D {
  return finiteVector(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function scale(vector: Vector3D, amount: number): Vector3D {
  return finiteVector(vector[0] * amount, vector[1] * amount, vector[2] * amount);
}

export function dot(a: Readonly<Vector3D>, b: Readonly<Vector3D>): number {
  return requireFinite(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], "Dot product");
}

export function cross(a: Vector3D, b: Vector3D): Vector3D {
  return finiteVector(
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  );
}

export function length(vector: Vector3D): number {
  return requireFinite(Math.hypot(vector[0], vector[1], vector[2]), "Vector length");
}

export function normalize(vector: Vector3D): Vector3D {
  if (!hasFiniteCoordinates(vector)) {
    throw new RangeError("Cannot normalize a vector with non-finite coordinates.");
  }
  const [x, y, z] = vector;
  const largest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (largest === 0) return [0, 0, 0];

  const scaled: Vector3D = [x / largest, y / largest, z / largest];
  return scale(scaled, 1 / length(scaled));
}

export function pointDistance(a: Readonly<Point3D>, b: Readonly<Point3D>): number {
  requireSupportedCoordinates(a);
  requireSupportedCoordinates(b);
  return length(subtract(a, b));
}

export function arePointsNear(a: Readonly<Point3D>, b: Readonly<Point3D>, tolerance: number): boolean {
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError("Distance tolerance must be finite and nonnegative.");
  }
  return pointDistance(a, b) <= tolerance;
}
