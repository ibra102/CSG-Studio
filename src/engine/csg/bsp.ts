import { coplanarFacing, reversePlane } from "../math/plane.ts";
import type { Plane } from "../math/plane.ts";
import { createExactPolygonSplitContext, reverseConvexPolygon, splitConvexPolygon } from "../mesh/polygon.ts";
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
    this.budget.work((polygon.vertices.length + 2) ** 2);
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

/** Absent front is outside, absent back is inside. An empty root can describe either uniform space. */
export class BspTree {
  private readonly context: BspContext;
  private plane: Plane | null = null;
  private polygons: ConvexPolygon[] = [];
  private front?: BspTree;
  private back?: BspTree;
  private emptyInside = false;

  constructor(context: BspContext) {
    this.context = context;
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

  clipPolygons(polygons: readonly ConvexPolygon[]): ConvexPolygon[] {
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
