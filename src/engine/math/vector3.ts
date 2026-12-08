import type { Point3D, Vector3D } from "../mesh/types.ts";

export function add(a: Point3D, b: Point3D): Point3D {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function subtract(a: Point3D, b: Point3D): Vector3D {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(vector: Vector3D, amount: number): Vector3D {
  return [vector[0] * amount, vector[1] * amount, vector[2] * amount];
}

export function dot(a: Vector3D, b: Vector3D): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vector3D, b: Vector3D): Vector3D {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function length(vector: Vector3D): number {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

export function normalize(vector: Vector3D): Vector3D {
  const vectorLength = length(vector);
  if (vectorLength === 0) {
    return [0, 0, 0];
  }
  return [vector[0] / vectorLength, vector[1] / vectorLength, vector[2] / vectorLength];
}
