import { dyadic, plus, roundedRatio, times } from "./dyadic.ts";
import type { Dyadic, Sign } from "./dyadic.ts";
import type { AffineTransform } from "./affine.ts";
import type { Point3D } from "../mesh/types.ts";

/** Integer homogeneous coordinates. Point denominators are positive and the tuple is primitive. */
export type ExactPoint = readonly [bigint, bigint, bigint, bigint];
export type ExactPlane = readonly [bigint, bigint, bigint, bigint];
type Integers3 = readonly [bigint, bigint, bigint];

const one: Dyadic = { coefficient: 1n, exponent: 0 };
const integer = (coefficient: bigint): Dyadic => ({ coefficient, exponent: 0 });
const abs = (value: bigint) => value < 0n ? -value : value;

export function integerSign(value: bigint): Sign {
  return value < 0n ? -1 : value > 0n ? 1 : 0;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function primitive(a: bigint, b: bigint, c: bigint, d: bigint): ExactPoint {
  const divisor = gcd(gcd(abs(a), abs(b)), gcd(abs(c), abs(d)));
  if (divisor === 0n) throw new RangeError("Zero homogeneous tuple.");
  return [a / divisor, b / divisor, c / divisor, d / divisor];
}

export function integerCoefficients(a: Dyadic, b: Dyadic, c: Dyadic, d: Dyadic): ExactPlane {
  const exponent = Math.min(a.exponent, b.exponent, c.exponent, d.exponent, 0);
  const coefficient = (v: Dyadic) => v.coefficient << BigInt(v.exponent - exponent);
  return primitive(coefficient(a), coefficient(b), coefficient(c), coefficient(d));
}

export function unorientedNormalKey([a, b, c]: ExactPlane): string {
  const direction = (a || b || c) < 0n ? -1n : 1n;
  return primitive(direction * a, direction * b, direction * c, 0n).join(",");
}

export function exactPoint(point: Readonly<Point3D>): ExactPoint {
  return integerCoefficients(dyadic(point[0]), dyadic(point[1]), dyadic(point[2]), one);
}

export function transformExactPoint([x, y, z, w]: ExactPoint, transform: AffineTransform): ExactPoint {
  const coordinate = (axis: number): Dyadic => {
    const [a, b, c] = transform.linear[axis].map(dyadic);
    return plus(
      plus(times(a, integer(x)), times(b, integer(y))),
      plus(times(c, integer(z)), times(dyadic(transform.translation[axis]), integer(w))),
    );
  };
  return integerCoefficients(coordinate(0), coordinate(1), coordinate(2), integer(w));
}

export function exactKey(point: ExactPoint): string {
  return point.join(",");
}

export function samePoint(a: ExactPoint, b: ExactPoint): boolean {
  return a === b || a.every((value, i) => value === b[i]);
}

export function evaluate(plane: ExactPlane, [x, y, z, w]: ExactPoint): bigint {
  return plane[0] * x + plane[1] * y + plane[2] * z + plane[3] * w;
}

export function exactCrossing(a: ExactPoint, b: ExactPoint, da: bigint, db: bigint): ExactPoint {
  // da and db are homogeneous evaluation numerators. The endpoint denominators cancel.
  const x = da * b[0] - db * a[0];
  const y = da * b[1] - db * a[1];
  const z = da * b[2] - db * a[2];
  const w = da * b[3] - db * a[3];
  return w < 0n ? primitive(-x, -y, -z, -w) : primitive(x, y, z, w);
}

export function roundPoint(point: ExactPoint): Point3D {
  const divisor = integer(point[3]);
  return [roundedRatio(integer(point[0]), divisor), roundedRatio(integer(point[1]), divisor),
    roundedRatio(integer(point[2]), divisor)];
}

export function withinRoundingError(exact: ExactPoint, rounded: Readonly<Point3D>, tolerance: number): boolean {
  const stored = exactPoint(rounded);
  if (tolerance === 0) return samePoint(exact, stored);
  const error = differenceNumerators(exact, stored);
  const bound = dyadic(tolerance);
  const denominator = exact[3] * stored[3];
  const scaled = bound.coefficient * denominator;
  const squared = error[0] ** 2n + error[1] ** 2n + error[2] ** 2n;
  return bound.exponent < 0
    ? squared << BigInt(-2 * bound.exponent) <= scaled ** 2n
    : squared <= (scaled ** 2n) << BigInt(2 * bound.exponent);
}

export function compareCoordinate(a: ExactPoint, b: ExactPoint, axis: number): Sign {
  return integerSign(a[axis] * b[3] - b[axis] * a[3]);
}

function differenceNumerators(a: ExactPoint, b: ExactPoint): Integers3 {
  return [a[0] * b[3] - b[0] * a[3], a[1] * b[3] - b[1] * a[3], a[2] * b[3] - b[2] * a[3]];
}

export function projectedSign(a: ExactPoint, b: ExactPoint, c: ExactPoint, axis: number): Sign {
  const x = (axis + 1) % 3;
  const y = (axis + 2) % 3;
  return integerSign(
    (b[x] * a[3] - a[x] * b[3]) * (c[y] * a[3] - a[y] * c[3]) -
    (b[y] * a[3] - a[y] * b[3]) * (c[x] * a[3] - a[x] * c[3]),
  );
}

export function collinear(a: ExactPoint, b: ExactPoint, c: ExactPoint): boolean {
  return projectedSign(a, b, c, 0) === 0 && projectedSign(a, b, c, 1) === 0 && projectedSign(a, b, c, 2) === 0;
}

export function planeThrough(a: ExactPoint, b: ExactPoint, c: ExactPoint): ExactPlane {
  const [u, v, w] = differenceNumerators(b, a);
  const [x, y, z] = differenceNumerators(c, a);
  const nx = v * z - w * y;
  const ny = w * x - u * z;
  const nz = u * y - v * x;
  return primitive(nx * a[3], ny * a[3], nz * a[3], -(nx * a[0] + ny * a[1] + nz * a[2]));
}

export function bitWidth(tuple: ExactPoint): number {
  return Math.max(...tuple.map(value => abs(value).toString(2).length));
}

export function dominantAxis(plane: ExactPlane): number {
  let axis = 0;
  for (let i = 1; i < 3; i += 1) if (abs(plane[i]) > abs(plane[axis])) axis = i;
  return axis;
}
