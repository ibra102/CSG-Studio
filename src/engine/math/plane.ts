import type { Point3D } from "../mesh/types.ts";
import { dyadic, minus, negate, plus, roundedRatio, sign, times } from "./dyadic.ts";
import type { Dyadic } from "./dyadic.ts";
import { exactCross, exactDifference, exactDot } from "./predicates.ts";
import type { ExactVector } from "./predicates.ts";
import { requireSupportedCoordinates } from "./tolerance.ts";
import { integerCoefficients, planeThrough, roundPoint } from "./homogeneous.ts";
import type { ExactPlane, ExactPoint } from "./homogeneous.ts";

export type Plane = Readonly<{ anchor: Readonly<Point3D>; normal: Readonly<Point3D> }>;
export type PlaneSide = "FRONT" | "BACK" | "ON_PLANE";
export type SegmentPlaneIntersection =
  | { kind: "none" }
  | { kind: "endpoint"; endpoint: 0 | 1; point: Readonly<Point3D>; exact: boolean }
  | { kind: "coplanar"; exact: boolean }
  | { kind: "crossing"; t: number; point: Readonly<Point3D> };

type PlaneData = {
  normal: ExactVector;
  normSquared: Dyadic;
  distanceDivisor: Dyadic;
  axis: number;
  offset?: Dyadic;
};

const planes = new WeakMap<Plane, PlaneData>();
const equations = new WeakMap<Plane, ExactPlane>();

export function exactPlaneEquation(plane: Plane): ExactPlane {
  const cached = equations.get(plane);
  if (cached) return cached;
  const normal = planeData(plane).normal;
  const anchor = plane.anchor;
  const equation = integerCoefficients(normal[0], normal[1], normal[2], negate(exactDot(normal,
    [dyadic(anchor[0]), dyadic(anchor[1]), dyadic(anchor[2])])));
  equations.set(plane, equation);
  return equation;
}

function planeData(plane: Plane): PlaneData {
  const data = planes.get(plane);
  if (!data) throw new RangeError("Expected a plane constructed by the engine.");
  return data;
}

export function distanceTolerance(value: number): Dyadic {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("Distance tolerance must be finite and nonnegative.");
  return dyadic(value);
}

function makePlane(anchor: Readonly<Point3D>, normal: ExactVector, offset?: Dyadic): Plane {
  const magnitudes = normal.map(component => sign(component) < 0 ? negate(component) : component);
  let axis = 0;
  for (let i = 1; i < 3; i += 1) {
    if (sign(minus(magnitudes[i], magnitudes[axis])) > 0) axis = i;
  }
  const largest = magnitudes[axis];
  if (sign(largest) === 0) throw new RangeError("Plane points must be non-collinear.");
  const x = roundedRatio(normal[0], largest);
  const y = roundedRatio(normal[1], largest);
  const z = roundedRatio(normal[2], largest);
  const length = Math.hypot(x, y, z);
  const plane: Plane = Object.freeze({
    anchor: Object.freeze([...anchor] as Point3D),
    normal: Object.freeze([x / length, y / length, z / length] as Point3D),
  });
  planes.set(plane, { normal, normSquared: exactDot(normal, normal), distanceDivisor: times(largest, dyadic(length)), axis, offset });
  return plane;
}

export function planeFromPoints(a: Readonly<Point3D>, b: Readonly<Point3D>, c: Readonly<Point3D>): Plane {
  [a, b, c].forEach(requireSupportedCoordinates);
  return makePlane(a, exactCross(exactDifference(b, a), exactDifference(c, a)));
}

function planeFromEquation(anchor: Readonly<Point3D>, equation: ExactPlane): Plane {
  const [a, b, c, d] = equation.map(coefficient => ({ coefficient, exponent: 0 }));
  const plane = makePlane(anchor, [a, b, c], d);
  equations.set(plane, equation);
  return plane;
}

export function planeFromExactPoints(a: ExactPoint, b: ExactPoint, c: ExactPoint): Plane {
  return planeFromEquation(roundPoint(a), planeThrough(a, b, c));
}

export function reversePlane(plane: Plane): Plane {
  const [a, b, c, d] = exactPlaneEquation(plane);
  return planeFromEquation(plane.anchor, [-a, -b, -c, -d]);
}

function evaluation(plane: Plane, data: PlaneData, point: Readonly<Point3D>): Dyadic {
  requireSupportedCoordinates(point);
  return data.offset
    ? plus(exactDot(data.normal, [dyadic(point[0]), dyadic(point[1]), dyadic(point[2])]), data.offset)
    : exactDot(data.normal, exactDifference(point, plane.anchor));
}

function classify(value: Dyadic, data: PlaneData, tolerance: Dyadic): PlaneSide {
  const side = sign(value);
  if (side === 0 || (sign(tolerance) !== 0 &&
    sign(minus(times(value, value), times(times(tolerance, tolerance), data.normSquared))) <= 0)) {
    return "ON_PLANE";
  }
  return side === 1 ? "FRONT" : "BACK";
}

export function signedPlaneDistance(plane: Plane, point: Readonly<Point3D>): number {
  const data = planeData(plane);
  return roundedRatio(evaluation(plane, data, point), data.distanceDivisor);
}

export function classifyPointToPlane(plane: Plane, point: Readonly<Point3D>, tolerance = 0): PlaneSide {
  const data = planeData(plane);
  return classify(evaluation(plane, data, point), data, distanceTolerance(tolerance));
}

export function planeProjection(plane: Plane): { axis: number; facing: -1 | 1 } {
  const { axis, normal } = planeData(plane);
  return { axis, facing: sign(normal[axis]) < 0 ? -1 : 1 };
}

export function coplanarFacing(a: Plane, b: Plane): "same" | "opposite" | null {
  const first = exactPlaneEquation(a);
  const second = exactPlaneEquation(b);
  if (first.every((value, i) => value === second[i])) return "same";
  if (first.every((value, i) => value === -second[i])) return "opposite";
  return null;
}

export function intersectSegmentPlane(
  plane: Plane,
  a: Readonly<Point3D>,
  b: Readonly<Point3D>,
  tolerance = 0,
): SegmentPlaneIntersection {
  const data = planeData(plane);
  const band = distanceTolerance(tolerance);
  const da = evaluation(plane, data, a);
  const db = evaluation(plane, data, b);
  const sa = classify(da, data, band);
  const sb = classify(db, data, band);
  if (sa === "ON_PLANE" && sb === "ON_PLANE") {
    return { kind: "coplanar", exact: sign(da) === 0 && sign(db) === 0 };
  }
  if (sa === "ON_PLANE") return { kind: "endpoint", endpoint: 0, point: a, exact: sign(da) === 0 };
  if (sb === "ON_PLANE") return { kind: "endpoint", endpoint: 1, point: b, exact: sign(db) === 0 };
  if (sa === sb) return { kind: "none" };

  const divisor = minus(da, db);
  const t = roundedRatio(da, divisor);
  // Evaluate the symmetric rational expression instead of interpolating with the rounded t.
  const numerator = (axis: number) => minus(times(da, dyadic(b[axis])), times(db, dyadic(a[axis])));
  const numerators: ExactVector = [numerator(0), numerator(1), numerator(2)];
  const point: Point3D = [
    roundedRatio(numerators[0], divisor), roundedRatio(numerators[1], divisor), roundedRatio(numerators[2], divisor),
  ];
  requireSupportedCoordinates(point);
  const residual = (axis: number) => minus(times(dyadic(point[axis]), divisor), numerators[axis]);
  const error: ExactVector = [residual(0), residual(1), residual(2)];
  const allowedError = times(band, divisor);
  if (sign(minus(exactDot(error, error), times(allowedError, allowedError))) > 0) {
    throw new RangeError(tolerance === 0
      ? "Segment-plane crossing is not exactly representable at zero tolerance."
      : "Segment-plane crossing cannot be represented reliably within the tolerance.");
  }
  if (!(t > 0 && t < 1) || point.every((value, i) => value === a[i]) || point.every((value, i) => value === b[i]) ||
    classify(evaluation(plane, data, point), data, band) !== "ON_PLANE") {
    throw new RangeError("Segment-plane crossing cannot be represented reliably within the tolerance.");
  }
  return { kind: "crossing", t, point: Object.freeze(point) };
}
