import { dyadic, minus, plus, sign, times } from "./dyadic.ts";
import type { Dyadic, Sign } from "./dyadic.ts";
import { hasFiniteCoordinates } from "./tolerance.ts";
import type { Point3D } from "../mesh/types.ts";

export type Point2D = readonly [number, number];
export type ExactVector = readonly [Dyadic, Dyadic, Dyadic];

function isPoint2D(point: Point2D): boolean {
  return Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function difference(a: number, b: number): Dyadic {
  return minus(dyadic(a), dyadic(b));
}

export function orient2D(a: Point2D, b: Point2D, c: Point2D): Sign {
  if (!isPoint2D(a) || !isPoint2D(b) || !isPoint2D(c)) throw new RangeError("Expected finite 2D points.");
  return sign(minus(
    times(difference(b[0], a[0]), difference(c[1], a[1])),
    times(difference(b[1], a[1]), difference(c[0], a[0])),
  ));
}

export function exactDifference(a: Readonly<Point3D>, b: Readonly<Point3D>): ExactVector {
  return [difference(a[0], b[0]), difference(a[1], b[1]), difference(a[2], b[2])];
}

export function exactCross(a: ExactVector, b: ExactVector): ExactVector {
  return [
    minus(times(a[1], b[2]), times(a[2], b[1])),
    minus(times(a[2], b[0]), times(a[0], b[2])),
    minus(times(a[0], b[1]), times(a[1], b[0])),
  ];
}

export function exactDot(a: ExactVector, b: ExactVector): Dyadic {
  return plus(plus(times(a[0], b[0]), times(a[1], b[1])), times(a[2], b[2]));
}

export function orient3D(a: Readonly<Point3D>, b: Readonly<Point3D>, c: Readonly<Point3D>, p: Readonly<Point3D>): Sign {
  if (![a, b, c, p].every(hasFiniteCoordinates)) throw new RangeError("Expected finite 3D points.");
  return sign(exactDot(exactCross(exactDifference(b, a), exactDifference(c, a)), exactDifference(p, a)));
}
