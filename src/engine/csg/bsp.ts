import { evaluate, integerSign } from "../math/homogeneous.ts";
import type { ExactPoint } from "../math/homogeneous.ts";
import { coplanarFacing, exactPlaneEquation, reversePlane } from "../math/plane.ts";
import type { Plane } from "../math/plane.ts";
import { createExactPolygonSplitContext, polygonPosition, reverseConvexPolygon, splitConvexPolygon } from "../mesh/polygon.ts";
import type { ConvexPolygon, PolygonSplitContext } from "../mesh/polygon.ts";
import { BooleanBudget, CsgBooleanError } from "./budget.ts";

export class BspContext {
  readonly tolerance: number;
  readonly budget: BooleanBudget;
  private readonly cuts = new WeakMap<Plane, PolygonSplitContext>();
  private readonly reversedPlanes = new WeakMap<Plane, Plane>();

  constructor(tolerance: number, budget: BooleanBudget) {
    this.tolerance = tolerance;
    this.budget = budget;
  }

  reverse(plane: Plane): Plane {
    const cached = this.reversedPlanes.get(plane);
    if (cached) return cached;
    const reversed = reversePlane(plane);
    this.reversedPlanes.set(plane, reversed);
    this.reversedPlanes.set(reversed, plane);
    return reversed;
  }

  distribute(
    polygon: ConvexPolygon, plane: Plane, same: ConvexPolygon[], opposite: ConvexPolygon[],
    front: ConvexPolygon[], back: ConvexPolygon[],
  ): void {
    this.budget.work(polygon.vertices.length);
    // A plane and its complement cut the same edges. Share the crossing objects across inversion.
    const flipped = this.reversedPlanes.get(plane);
    let cut = this.cuts.get(plane) ?? (flipped && this.cuts.get(flipped));
    if (!cut) {
      cut = createExactPolygonSplitContext(plane, this.tolerance, bits => this.budget.exact(bits));
      this.cuts.set(plane, cut);
    }
    const reversed = cut.plane !== plane;
    try {
      const result = splitConvexPolygon(polygon, cut);
      switch (result.kind) {
        case "front": (reversed ? back : front).push(polygon); break;
        case "back": (reversed ? front : back).push(polygon); break;
        case "spanning":
          this.budget.fragments(2);
          this.budget.work(result.front.vertices.length ** 2 + result.back.vertices.length ** 2);
          front.push(reversed ? result.back : result.front);
          back.push(reversed ? result.front : result.back);
          break;
        case "coplanar":
        case "within-tolerance": {
          // Rounded fragment vertices retain their original support. Only proven equal supports qualify here.
          const facing = coplanarFacing(polygon.plane, plane);
          if (!facing) throw new CsgBooleanError("AMBIGUOUS_GEOMETRY", "Distinct supporting planes fall within the cut tolerance.");
          (facing === "same" ? same : opposite).push(polygon);
          break;
        }
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new CsgBooleanError("AMBIGUOUS_GEOMETRY", error.message, { cause: error });
    }
  }
}

type Coplanar = "same" | "opposite" | "both" | "neither";

/** Absent front is outside, absent back is inside. An empty root can describe either uniform space. */
export class BspTree {
  private readonly context: BspContext;
  private plane: Plane | null = null;
  private polygons: ConvexPolygon[] = [];
  private front?: BspTree;
  private back?: BspTree;
  private emptyInside = false;
  private convex?: Plane[];
  private convexInverted = false;

  constructor(context: BspContext) {
    this.context = context;
  }

  buildOperand(polygons: readonly ConvexPolygon[]): void {
    const planes = new Map<string, Plane>();
    for (const { plane } of polygons) planes.set(exactPlaneEquation(plane).join(","), plane);
    // A convex boundary makes a face-plane BSP a one-sided chain. Store its half-spaces
    // directly once exact predicates prove that every plane supports the entire operand.
    if (planes.size >= 32) {
      const vertices = [...new Set(polygons.flatMap(polygon => polygon.vertices))].map(polygonPosition);
      const convex = [...planes.values()];
      const supports = convex.every(plane => {
        const equation = exactPlaneEquation(plane);
        for (const point of vertices) {
          this.context.budget.work();
          if (evaluate(equation, point) > 0n) return false;
        }
        return true;
      });
      if (supports) {
        this.context.budget.enter(1);
        this.convex = convex;
        this.polygons = [...polygons];
        return;
      }
    }
    this.build(polygons);
  }

  build(polygons: readonly ConvexPolygon[], depth = 1): void {
    if (polygons.length === 0) return;
    this.context.budget.enter(depth);
    this.plane ??= polygons[0].plane;
    const front: ConvexPolygon[] = [];
    const back: ConvexPolygon[] = [];
    for (const polygon of polygons) {
      this.context.distribute(polygon, this.plane, this.polygons, this.polygons, front, back);
    }
    if (front.length) (this.front ??= new BspTree(this.context)).build(front, depth + 1);
    if (back.length) (this.back ??= new BspTree(this.context)).build(back, depth + 1);
  }

  invert(): void {
    this.context.budget.work(this.polygons.length + 1);
    if (this.convex) {
      this.convexInverted = !this.convexInverted;
      this.polygons = this.polygons.map(polygon =>
        reverseConvexPolygon(polygon, this.context.reverse(polygon.plane)));
      return;
    }
    if (!this.plane) {
      this.emptyInside = !this.emptyInside;
      return;
    }
    this.plane = this.context.reverse(this.plane);
    this.polygons = this.polygons.map(polygon =>
      reverseConvexPolygon(polygon, this.context.reverse(polygon.plane)));
    this.front?.invert();
    this.back?.invert();
    [this.front, this.back] = [this.back, this.front];
  }

  get isConvex(): boolean {
    return this.convex !== undefined;
  }

  clipAgainstConvex(polygons: readonly ConvexPolygon[], keepInside: boolean, coplanar: Coplanar): ConvexPolygon[] {
    const output: ConvexPolygon[] = [];
    const planes = this.convex!;
    const equations = planes.map(exactPlaneEquation);
    const signsByPoint = new Map<ExactPoint, Int8Array>();
    const classifications = (point: ExactPoint) => {
      let signs = signsByPoint.get(point);
      if (!signs) {
        signs = new Int8Array(planes.length);
        signsByPoint.set(point, signs);
      }
      return signs;
    };
    for (const polygon of polygons) {
      this.context.budget.work();
      const points = polygon.vertices.map(polygonPosition);
      const signs = points.map(classifications);
      const cuts: { plane: Plane; distance: number }[] = [];
      let outside = false;
      for (let i = 0; i < planes.length; i += 1) {
        const plane = planes[i];
        const sides = signs.map((cached, vertex) => {
          // Zero is the uncomputed sentinel. Encode negative, zero and positive as 1–3.
          if (!cached[i]) {
            this.context.budget.work();
            cached[i] = 2 + integerSign(evaluate(equations[i], points[vertex]));
          }
          return cached[i] - 2;
        });
        if (sides.every(side => side === 0)) {
          const facing = coplanarFacing(polygon.plane, plane);
          if (coplanar !== "both" && coplanar !== facing) {
            outside = true;
            break;
          }
        } else if (sides.every(side => side >= 0)) {
          // A remaining point or edge contact has no polygon area in the interior.
          outside = true;
          break;
        } else if (sides.some(side => side > 0)) {
          // Clip the largest protrusions first. This only orders the exact cuts.
          const distance = Math.max(...polygon.vertices.map(({ point }) =>
            plane.normal.reduce((sum, normal, axis) => sum + normal * (point[axis] - plane.anchor[axis]), 0)));
          cuts.push({ plane, distance });
        }
      }
      if (outside) {
        if (!keepInside) output.push(polygon);
        continue;
      }
      let inside: ConvexPolygon[] = [polygon];
      const pieces: ConvexPolygon[] = [];
      cuts.sort((a, b) => b.distance - a.distance);
      for (const { plane } of cuts) {
        const back: ConvexPolygon[] = [];
        const front = keepInside ? [] : pieces;
        for (const candidate of inside) this.context.distribute(candidate, plane, front, back, front, back);
        inside = back;
        if (!inside.length) break;
      }
      if (keepInside) output.push(...inside);
      else if (inside.length) output.push(...pieces);
      else output.push(polygon);
    }
    return output;
  }

  clipPolygons(polygons: readonly ConvexPolygon[]): ConvexPolygon[] {
    if (this.convex) return this.clipAgainstConvex(polygons, this.convexInverted, "opposite");
    if (!this.plane) return this.emptyInside ? [] : [...polygons];
    if (!polygons.length) return [];
    const front: ConvexPolygon[] = [];
    const back: ConvexPolygon[] = [];
    for (const polygon of polygons) this.context.distribute(polygon, this.plane, front, back, front, back);
    const keptFront = this.front ? this.front.clipPolygons(front) : front;
    return this.back ? keptFront.concat(this.back.clipPolygons(back)) : keptFront;
  }

  clipTo(other: BspTree): void {
    this.context.budget.work();
    this.polygons = other.clipPolygons(this.polygons);
    this.front?.clipTo(other);
    this.back?.clipTo(other);
  }

  collect(output: ConvexPolygon[] = []): ConvexPolygon[] {
    for (const polygon of this.polygons) output.push(polygon);
    this.front?.collect(output);
    this.back?.collect(output);
    return output;
  }
}
