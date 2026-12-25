import type { Vector3D } from "../mesh/types.ts";

export const MAX_ABSOLUTE_COORDINATE = 1e100;
export const MIN_PRIMITIVE_DIMENSION = 1e-155;
export const MAX_PRIMITIVE_DIMENSION = MAX_ABSOLUTE_COORDINATE;
export const MAX_RADIAL_SEGMENTS = 4096;
export const MAX_SPHERE_TRIANGLES = 131_072;

/** Dimensionless allowance for rounding in the products and subtraction of a cross component. */
export const RELATIVE_ROUNDING_TOLERANCE = 8 * Number.EPSILON;

export function requireFinite(value: number, description: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${description} must be finite.`);
  }
  return value;
}

export function hasFiniteCoordinates(point: unknown): point is Vector3D {
  return Array.isArray(point) && point.length === 3 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1]) && Number.isFinite(point[2]);
}

export function hasSupportedCoordinates([x, y, z]: Readonly<Vector3D>): boolean {
  return Math.abs(x) <= MAX_ABSOLUTE_COORDINATE && Math.abs(y) <= MAX_ABSOLUTE_COORDINATE &&
    Math.abs(z) <= MAX_ABSOLUTE_COORDINATE;
}

export function requireSupportedCoordinates(point: Readonly<Vector3D>): void {
  if (!hasFiniteCoordinates(point) || !hasSupportedCoordinates(point)) {
    throw new RangeError(`Vertex coordinates must be finite with magnitude at most ${MAX_ABSOLUTE_COORDINATE}.`);
  }
}

export function requirePrimitiveDimension(value: number, name: string): void {
  if (!Number.isFinite(value) || value < MIN_PRIMITIVE_DIMENSION || value > MAX_PRIMITIVE_DIMENSION) {
    throw new RangeError(`${name} must be finite and between ${MIN_PRIMITIVE_DIMENSION} and ${MAX_PRIMITIVE_DIMENSION}.`);
  }
}

export function requireSegmentCount(value: number, minimum: number, name: string): void {
  if (!Number.isInteger(value) || value < minimum || value > MAX_RADIAL_SEGMENTS) {
    throw new RangeError(`${name} must be an integer between ${minimum} and ${MAX_RADIAL_SEGMENTS}.`);
  }
}

/** Cross products have units of area, as does this component-wise rounding bound. */
export function crossComponentTolerance(firstProduct: number, secondProduct: number): number {
  return RELATIVE_ROUNDING_TOLERANCE * Math.abs(firstProduct) +
    RELATIVE_ROUNDING_TOLERANCE * Math.abs(secondProduct);
}
