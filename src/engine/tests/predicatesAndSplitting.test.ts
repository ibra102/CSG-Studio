import {
  boundingBoxContainsPoint, boundingBoxesOverlap, classifyPointToPlane, createConvexPolygon,
  createPolygonSplitContext, createPolygonVertex, intersectSegmentPlane, orient2D, orient3D,
  planeFromPoints, reversePlane, signedPlaneDistance, splitConvexPolygon,
} from "../geometry.ts";
import type { ConvexPolygon, Point3D, PolygonSplit } from "../geometry.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function equal(actual: unknown, expected: unknown): void {
  check(JSON.stringify(actual) === JSON.stringify(expected),
    `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
}

function rejects(action: () => unknown, message: RegExp): void {
  try {
    action();
  } catch (error) {
    if (error instanceof RangeError && message.test(error.message)) return;
    throw error;
  }
  throw new Error(`Expected RangeError matching ${message}.`);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

const xPlane = planeFromPoints([0, 0, 0], [0, 1, 0], [0, 0, 1]);
const zPlane = planeFromPoints([0, 0, 0], [1, 0, 0], [0, 1, 0]);
const context = createPolygonSplitContext(xPlane);
const polygon = (...points: Point3D[]) => createConvexPolygon(points.map(createPolygonVertex));

function spanning(result: PolygonSplit): Extract<PolygonSplit, { kind: "spanning" }> {
  check(result.kind === "spanning", "Expected a spanning polygon.");
  return result;
}

function areaXY({ vertices }: ConvexPolygon): number {
  return vertices.reduce((area, { point: [x, y] }, i) => {
    const [nx, ny] = vertices[(i + 1) % vertices.length].point;
    return area + x * ny - y * nx;
  }, 0) / 2;
}

test("exact orientation resolves a determinant that ordinary products round to zero", () => {
  const eps = Number.EPSILON;
  equal(1 - (1 + eps) * (1 - eps), 0);
  equal(orient2D([0, 0], [1, 1 + eps], [1 - eps, 1]), 1);
  equal(orient2D([0, 0], [1 - eps, 1], [1, 1 + eps]), -1);
  equal(orient2D([1, 1 + eps], [1 - eps, 1], [0, 0]), 1);
  equal(orient2D([0, 0], [1, 1], [2, 2]), 0);
  equal(orient3D([0, 0, 0], [1, 1 + eps, 0], [1 - eps, 1, 0], [0, 0, 1]), 1);
});

test("3D orientation follows the right-hand normal and detects near-coplanar points", () => {
  const a: Point3D = [0, 0, 1];
  const b: Point3D = [1, 0, 1];
  const c: Point3D = [0, 1, 1];
  const p: Point3D = [0.25, 0.25, 1 + Number.EPSILON];
  equal([orient3D(a, b, c, p), orient3D(b, c, a, p), orient3D(a, c, b, p)], [1, 1, -1]);
  equal(orient3D(a, b, c, [0, 0, 1]), 0);
  equal(orient3D(a, b, c, [0, 0, 1 - Number.EPSILON]), -1);
  rejects(() => orient3D(a, b, c, [NaN, 0, 0]), /finite/);
});

test("exact predicates cover subnormal edges and large finite coordinates", () => {
  const tiny = Number.MIN_VALUE;
  const huge = Number.MAX_VALUE;
  equal(orient2D([0, 0], [tiny, 0], [0, tiny]), 1);
  equal(orient2D([-huge, 0], [huge, 0], [0, huge]), 1);
  equal(orient3D([0, 0, 0], [tiny, 0, 0], [0, tiny, 0], [0, 0, tiny]), 1);
  equal(orient3D([-1e100, 0, 0], [1e100, 0, 0], [0, 1e100, 0], [0, 0, 1e100]), 1);
  const tinyPlane = planeFromPoints([0, 0, 0], [tiny, 0, 0], [0, tiny, 0]);
  equal(signedPlaneDistance(tinyPlane, [0, 0, tiny]), tiny);
});

test("plane sides, reversal, and inclusive distance-band classification", () => {
  equal(classifyPointToPlane(zPlane, [20, 1, 0.25]), "FRONT");
  equal(classifyPointToPlane(zPlane, [20, 1, -0.25]), "BACK");
  equal(classifyPointToPlane(zPlane, [20, 1, 0]), "ON_PLANE");
  equal(classifyPointToPlane(zPlane, [20, 1, 0.25], 0.25), "ON_PLANE");
  equal(classifyPointToPlane(zPlane, [20, 1, -0.25], 0.25), "ON_PLANE");
  equal(classifyPointToPlane(zPlane, [0, 0, 0.25 + Number.EPSILON], 0.25), "FRONT");
  equal(signedPlaneDistance(reversePlane(zPlane), [20, 1, 0.25]), -0.25);
  const oblique = planeFromPoints([0, 0, 0], [1, -1, 0], [1, 0, -1]);
  equal(classifyPointToPlane(oblique, [1, 0, 0], 0.5), "FRONT");
  equal(classifyPointToPlane(oblique, [1, 0, 0], 0.6), "ON_PLANE");
  rejects(() => planeFromPoints([0, 0, 0], [1, 0, 0], [2, 0, 0]), /non-collinear/);
  rejects(() => classifyPointToPlane(zPlane, [0, 0, 1], -1), /tolerance/);
  const shifted = planeFromPoints([1e100, 0, 0], [1e100, 1, 0], [1e100, 0, 1]);
  equal(classifyPointToPlane(shifted, [1e100, 1, 2]), "ON_PLANE");
  equal(classifyPointToPlane(shifted, [0, 1, 2]), "BACK");
});

test("segment crossing is symmetric and distinguishes endpoint, coplanar and disjoint contacts", () => {
  const a = Object.freeze([-1, 0, 0] as const);
  const b = Object.freeze([3, 4, 0] as const);
  equal(intersectSegmentPlane(xPlane, a, b), { kind: "crossing", t: 0.25, point: [0, 1, 0] });
  equal(intersectSegmentPlane(xPlane, b, a), { kind: "crossing", t: 0.75, point: [0, 1, 0] });
  const on = Object.freeze([0, 3, 0] as const);
  const contact = intersectSegmentPlane(xPlane, b, on);
  check(contact.kind === "endpoint" && contact.endpoint === 1 && contact.exact && contact.point === on,
    "Endpoint contact must retain the source point.");
  equal(intersectSegmentPlane(xPlane, on, [0, 4, 0]), { kind: "coplanar", exact: true });
  equal(intersectSegmentPlane(xPlane, [1, 0, 0], [1, 4, 0]), { kind: "none" });
  equal(intersectSegmentPlane(xPlane, [0.125, 0, 0], [0.125, 4, 0], 0.125), { kind: "coplanar", exact: false });
  const near = Object.freeze([-0.125, 0, 0] as const);
  const snapped = intersectSegmentPlane(xPlane, near, b, 0.125);
  check(snapped.kind === "endpoint" && !snapped.exact && snapped.point === near, "Band contact reuses the endpoint.");
});

test("crossings round once, reject zero-tolerance rounding, and detect precision collapse", () => {
  rejects(() => intersectSegmentPlane(xPlane, [-1, 0, 0], [2, 1, 0]), /exactly representable/);
  rejects(() => intersectSegmentPlane(xPlane, [-1, 0, 0], [2, 1, 0], Number.MIN_VALUE), /reliably/);
  equal(intersectSegmentPlane(xPlane, [-1, 0, 0], [2, 1, 0], 1e-15),
    { kind: "crossing", t: 1 / 3, point: [0, 1 / 3, 0] });
  equal(intersectSegmentPlane(xPlane, [-1, 1, 0], [1, 1 + Number.EPSILON, 0], 1e-15),
    { kind: "crossing", t: 0.5, point: [0, 1, 0] });
  rejects(() => intersectSegmentPlane(xPlane, [-Number.MIN_VALUE, 0, 0], [1e100, 1, 0]), /represent/);
  const slanted = planeFromPoints([0, 0, 0], [1, 3, 0], [0, 0, 1]);
  rejects(() => intersectSegmentPlane(slanted, [0, 1, 0], [1, 1, 0], Number.MIN_VALUE), /reliably/);
});

test("polygon classification preserves single-sided and exactly coplanar input", () => {
  equal(splitConvexPolygon(polygon([1, 0, 0], [2, 0, 0], [1, 1, 0]), context).kind, "front");
  equal(splitConvexPolygon(polygon([-2, 0, 0], [-1, 0, 0], [-2, 1, 0]), context).kind, "back");
  const face = polygon([0, 0, 0], [1, 0, 0], [0, 1, 0]);
  equal(splitConvexPolygon(face, createPolygonSplitContext(zPlane)), { kind: "coplanar", polygon: face, facing: "same" });
  equal(splitConvexPolygon(face, createPolygonSplitContext(reversePlane(zPlane))),
    { kind: "coplanar", polygon: face, facing: "opposite" });
  const tilted = polygon([0, 0, 0], [0.5, 1, 0], [-0.5, 0, 1]);
  equal(splitConvexPolygon(tilted, createPolygonSplitContext(xPlane, 0.5)), { kind: "within-tolerance", polygon: tilted });
});

test("spanning triangle yields a quad and a triangle with the original winding, plane and total area", () => {
  const source = polygon([-2, 0, 0], [2, 0, 0], [2, 2, 0]);
  const snapshot = JSON.stringify(source);
  const { front, back } = spanning(splitConvexPolygon(source, context));
  equal(front.vertices.map(vertex => vertex.point), [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 1, 0]]);
  equal(back.vertices.map(vertex => vertex.point), [[-2, 0, 0], [0, 0, 0], [0, 1, 0]]);
  check(front.plane === source.plane && back.plane === source.plane, "Support plane identity is preserved.");
  equal([areaXY(front), areaXY(back), areaXY(source)], [3, 1, 4]);
  equal(JSON.stringify(source), snapshot);
  const nextPlane = planeFromPoints([0, 0.5, 0], [0, 0.5, 1], [1, 0.5, 0]);
  const next = spanning(splitConvexPolygon(front, createPolygonSplitContext(nextPlane)));
  check(next.front.plane === source.plane && next.back.plane === source.plane, "Resplit uses the original plane.");
  equal([areaXY(next.front), areaXY(next.back)], [2, 1]);
});

test("splitting through an existing vertex reuses it, and edge contact stays single-sided", () => {
  const source = polygon([-1, 0, 0], [1, 0, 0], [0, 1, 0]);
  const result = spanning(splitConvexPolygon(source, context));
  const tip = source.vertices[2];
  check(result.front.vertices.includes(tip) && result.back.vertices.includes(tip), "Both fragments reuse the tip.");
  equal([areaXY(result.front), areaXY(result.back)], [0.5, 0.5]);
  const contact = polygon([0, 0, 0], [1, 0, 0], [0, 1, 0]);
  equal(splitConvexPolygon(contact, context), { kind: "front", polygon: contact });
});

test("a toleranced split of an oblique polygon keeps its support and approximately conserves area", () => {
  // z = y, so the 3D area is the XY area times sqrt(2).
  const source = polygon([-1, 0, 0], [2, 1, 1], [2, 2, 2]);
  rejects(() => splitConvexPolygon(source, context), /exactly representable/);
  const cut = createPolygonSplitContext(xPlane, 1e-14);
  const { front, back } = spanning(splitConvexPolygon(source, cut));
  check(front.plane === source.plane && back.plane === source.plane, "Support plane survives rounding.");
  const frontArea = areaXY(front) * Math.SQRT2;
  const backArea = areaXY(back) * Math.SQRT2;
  check(frontArea > 0 && backArea > 0, "Both fragments preserve winding.");
  check(Math.abs(frontArea + backArea - 1.5 * Math.SQRT2) < 1e-14, "Areas sum to the analytical triangle area.");
  const again = spanning(splitConvexPolygon(source, cut));
  check(again.front.vertices.every((vertex, i) => vertex === front.vertices[i]), "Repeated split reuses all vertices.");
});

test("adjacent indexed faces share an intersection vertex in either edge direction", () => {
  const vertices = ([[-2, 0, 0], [2, 0, 0], [2, 2, 0], [-2, -2, 0]] as Point3D[]).map(createPolygonVertex);
  const upper = createConvexPolygon([vertices[0], vertices[1], vertices[2]]);
  const lower = createConvexPolygon([vertices[1], vertices[0], vertices[3]]);
  const cut = createPolygonSplitContext(xPlane);
  const upperCut = spanning(splitConvexPolygon(upper, cut));
  const lowerCut = spanning(splitConvexPolygon(lower, cut));
  const shared = upperCut.front.vertices.find(vertex => vertex.intersection?.edge.includes(vertices[0]) &&
    vertex.intersection.edge.includes(vertices[1]));
  check(shared && lowerCut.front.vertices.includes(shared) && lowerCut.back.vertices.includes(shared),
    "Reversed traversal reuses the crossing object.");
  equal(shared.point, [0, 0, 0]);
  const independent = spanning(splitConvexPolygon(polygon([-2, 0, 0], [2, 0, 0], [2, 2, 0]), cut));
  check(!independent.front.vertices.includes(shared), "Equal positions do not merge unrelated edges.");
});

test("invalid polygons and ambiguous tolerance seams fail explicitly", () => {
  rejects(() => polygon([0, 0, 0], [1, 0, 0], [2, 0, 0]), /zero area/);
  rejects(() => polygon([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 0]), /repeated/);
  rejects(() => polygon([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]), /supporting plane/);
  rejects(() => polygon([0, 0, 0], [2, 0, 0], [1, 0.5, 0], [2, 2, 0], [0, 2, 0]), /concave/);
  rejects(() => polygon([0, 0, 0], [2, 2, 0], [0, 2, 0], [2, 0, 0]), /self-crossing/);
  const band = polygon([-2, 0, 0], [-0.5, -2, 0], [0.5, -2, 0], [2, 0, 0], [0.5, 2, 0], [-0.5, 2, 0]);
  rejects(() => splitConvexPolygon(band, createPolygonSplitContext(xPlane, 0.5)), /ambiguous/);
});

test("closed AABBs overlap at face, edge and point contact and contain boundary points", () => {
  const unit = { min: [0, 0, 0] as Point3D, max: [1, 1, 1] as Point3D };
  const box = (min: Point3D, max: Point3D) => ({ min, max });
  for (const min of [[0.5, 0.5, 0.5], [1, 0, 0], [1, 1, 0], [1, 1, 1]] as Point3D[]) {
    const other = box(min, [2, 2, 2]);
    check(boundingBoxesOverlap(unit, other) && boundingBoxesOverlap(other, unit), "Closed AABB contact.");
  }
  check(boundingBoxesOverlap(unit, box([0.25, 0.25, 0.25], [0.75, 0.75, 0.75])), "Contained box overlaps.");
  check(!boundingBoxesOverlap(unit, box([1.01, 0, 0], [2, 2, 2])), "Disjoint boxes.");
  check(!boundingBoxesOverlap(unit, null) && !boundingBoxesOverlap(null, null), "Empty boxes never overlap.");
  check(boundingBoxContainsPoint(unit, [1, 0, 1]) && boundingBoxContainsPoint(unit, [0.5, 0.5, 0.5]), "Containment.");
  check(!boundingBoxContainsPoint(unit, [1.01, 0, 1]) && !boundingBoxContainsPoint(null, [0, 0, 0]), "Outside.");
});
