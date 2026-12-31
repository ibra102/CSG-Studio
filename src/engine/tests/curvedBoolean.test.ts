import {
  CsgBooleanError, cuboid, cylinder, difference, intersection, rotateMesh, sphere, translateMesh, union,
} from "../geometry.ts";
import type { Point3D, TriangleMesh } from "../geometry.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

type FacetedSolid = Point3D[][];
type Plane = { anchor: Point3D; normal: Point3D };

function subtract(a: Point3D, b: Point3D): Point3D {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Point3D, b: Point3D): Point3D {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: Point3D, b: Point3D): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function mean(points: Point3D[]): Point3D {
  const sum = points.reduce(([x, y, z], p) => [x + p[0], y + p[1], z + p[2]] as Point3D, [0, 0, 0]);
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
}
function bounds(points: Point3D[]): number[] {
  return [...[0, 1, 2].map(axis => Math.min(...points.map(point => point[axis]))),
    ...[0, 1, 2].map(axis => Math.max(...points.map(point => point[axis])))];
}
function faces(mesh: TriangleMesh): FacetedSolid {
  return mesh.triangles.map(triangle => triangle.map(i => mesh.vertices[i]));
}
function volume(facets: FacetedSolid): number {
  if (!facets.length) return 0;
  const center = mean(facets.flat());
  let total = 0;
  for (const [first, ...rest] of facets) {
    for (let i = 1; i < rest.length; i += 1) {
      total += dot(subtract(first, center), cross(subtract(rest[i - 1], center), subtract(rest[i], center)));
    }
  }
  return total / 6;
}
function support([a, b, c]: Point3D[]): Plane {
  const normal = cross(subtract(b, a), subtract(c, a));
  const length = Math.hypot(...normal);
  return { anchor: a, normal: [normal[0] / length, normal[1] / length, normal[2] / length] };
}
function distance(point: Point3D, plane: Plane): number {
  return dot(subtract(point, plane.anchor), plane.normal);
}

// The fixtures have extent at most 32 mm. This band is larger than the accumulated
// rounding in the reference cuts and much smaller than the 0.001 mm near-contact case.
const referenceEpsilon = 1e-10;
function samePoint(a: Point3D, b: Point3D): boolean {
  return Math.hypot(...subtract(a, b)) <= referenceEpsilon;
}
function addPoint(points: Point3D[], point: Point3D): void {
  if (!points.some(other => samePoint(point, other))) points.push(point);
}

/** Independent convex-cell reference. Reclose the whole cell after every half-space cut. */
function clipCell(boundary: FacetedSolid, plane: Plane): FacetedSolid {
  const next: FacetedSolid = [];
  const cap: Point3D[] = [];
  let cut = false;
  for (const face of boundary) {
    const polygon: Point3D[] = [];
    const distances = face.map(point => distance(point, plane));
    for (let i = 0; i < face.length; i += 1) {
      const j = (i + 1) % face.length;
      const a = face[i];
      const b = face[j];
      const da = distances[i];
      const db = distances[j];
      if (da > referenceEpsilon) cut = true;
      if (da <= referenceEpsilon) {
        addPoint(polygon, a);
        if (Math.abs(da) <= referenceEpsilon) addPoint(cap, a);
      }
      if ((da < -referenceEpsilon && db > referenceEpsilon) ||
          (db < -referenceEpsilon && da > referenceEpsilon)) {
        const t = da / (da - db);
        const p: Point3D = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
        addPoint(polygon, p);
        addPoint(cap, p);
      }
    }
    if (polygon.length >= 3) next.push(polygon);
  }
  if (!cut) return boundary;
  if (cap.length >= 3) {
    const center = mean(cap);
    const helper: Point3D = Math.abs(plane.normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const u = cross(helper, plane.normal);
    const v = cross(plane.normal, u);
    const angle = (point: Point3D) => {
      const radial = subtract(point, center);
      return Math.atan2(dot(radial, v), dot(radial, u));
    };
    cap.sort((a, b) => angle(a) - angle(b));
    next.push(cap);
  }
  return next;
}

function solid(mesh: TriangleMesh, expectedVolume: number, expectedBounds: number[], label: string): void {
  if (expectedVolume === 0) {
    check(mesh.vertices.length === 0 && mesh.triangles.length === 0, `${label} must be empty`);
    return;
  }
  const edges = new Map<string, { count: number; orientation: number }>();
  const links = mesh.vertices.map(() => new Map<number, number>());
  for (const [a, b, c] of mesh.triangles) {
    links[a].set(b, c);
    links[b].set(c, a);
    links[c].set(a, b);
    const u = subtract(mesh.vertices[b], mesh.vertices[a]);
    const v = subtract(mesh.vertices[c], mesh.vertices[a]);
    check(Math.hypot(...cross(u, v)) > 0, `${label} has a degenerate face`);
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      const key = from < to ? `${from}:${to}` : `${to}:${from}`;
      const edge = edges.get(key) ?? { count: 0, orientation: 0 };
      edge.count += 1;
      edge.orientation += from < to ? 1 : -1;
      edges.set(key, edge);
    }
  }
  check([...edges.values()].every(edge => edge.count === 2 && edge.orientation === 0),
    `${label} has an open, overfull or inconsistent edge`);
  for (const link of links) {
    const start = link.keys().next().value;
    check(start !== undefined, `${label} contains an unused vertex`);
    let current = start;
    let visited = 0;
    do {
      const next = link.get(current);
      check(next !== undefined && visited < link.size, `${label} has an open vertex link`);
      current = next;
      visited += 1;
    } while (current !== start);
    check(visited === link.size, `${label} has a vertex shared by separate fans`);
  }
  const actual = volume(faces(mesh));
  const allowed = 1e-11 * Math.max(1, expectedVolume);
  check(actual > 0 && Math.abs(actual - expectedVolume) <= allowed,
    `${label} volume ${actual}, expected ${expectedVolume} ± ${allowed}`);
  check(bounds(mesh.vertices).every((value, i) => Math.abs(value - expectedBounds[i]) <= 1e-8),
    `${label} bounds ${bounds(mesh.vertices)}, expected ${expectedBounds}`);
}

function verifyPair(a: TriangleMesh, b: TriangleMesh, touching = false): void {
  const facetsA = faces(a);
  const facetsB = faces(b);
  const supportA = facetsA.map(support);
  const supportB = facetsB.map(support);
  const overlappingCell = supportB.reduce(clipCell, facetsA);
  const shared = touching ? 0 : Math.max(0, volume(overlappingCell));
  const cellVertices = overlappingCell.flat();
  const volumeA = volume(facetsA);
  const volumeB = volume(facetsB);
  const seam = cellVertices.filter(vertex =>
    supportA.some(plane => Math.abs(distance(vertex, plane)) <= referenceEpsilon) &&
    supportB.some(plane => Math.abs(distance(vertex, plane)) <= referenceEpsilon));
  const remainderBounds = (mesh: TriangleMesh, other: Plane[]) =>
    shared === 0 ? bounds(mesh.vertices) : bounds([
      ...mesh.vertices.filter(vertex => other.some(plane => distance(vertex, plane) >= -referenceEpsilon)),
      ...seam,
    ]);
  for (const [first, second] of [[a, b], [b, a]]) {
    if (touching) {
      let error: unknown;
      try {
        union(first, second);
      } catch (caught) {
        error = caught;
      }
      check(error instanceof CsgBooleanError && error.code === "UNSUPPORTED_TOPOLOGY",
        "A point-contact union must report unsupported topology.");
    } else {
      solid(union(first, second), volumeA + volumeB - shared, bounds([...a.vertices, ...b.vertices]), "union");
    }
    solid(intersection(first, second), shared, bounds(cellVertices), "intersection");
  }
  solid(difference(a, b), Math.max(0, volumeA - shared) < 1e-10 ? 0 : volumeA - shared,
    remainderBounds(a, supportB), "first minus second");
  solid(difference(b, a), Math.max(0, volumeB - shared) < 1e-10 ? 0 : volumeB - shared,
    remainderBounds(b, supportA), "second minus first");
}

const configurations = [
  { name: "partial overlap", radius: 7, height: 18, offset: [6, 4, 2] },
  { name: "through bore", radius: 4, height: 30, offset: [0, 0, 0] },
  { name: "blind bore", radius: 4, height: 16, offset: [0, 10, 0] },
  { name: "offset cylinder", radius: 7, height: 30, offset: [6, 0, 2] },
  { name: "rotated cylinder", radius: 4, height: 30, offset: [2, 1, 1], angle: 29 },
  { name: "contained cylinder", radius: 3, height: 6, offset: [0, 0, 0] },
  { name: "enclosed sphere", radius: 16, height: 30, offset: [0, 0, 0] },
  { name: "separated solids", radius: 7, height: 30, offset: [20, 0, 0] },
  { name: "point contact", radius: 7, height: 30, offset: [17, 0, 0], touching: true },
  { name: "nearly tangent", radius: 7, height: 30, offset: [16.999, 0, 0] },
  { name: "centered editor defaults", radius: 7, height: 30, offset: [0, 0, 0] },
] satisfies { name: string; radius: number; height: number; offset: Point3D; angle?: number; touching?: boolean }[];

for (const [width, height, segments] of [[4, 2, 4], [8, 4, 16], [16, 8, 32], [32, 16, 64]]) {
  for (const setup of configurations) {
    test(`${setup.name} at sphere ${width}×${height} and cylinder ${segments}`, () => {
      const a = sphere(10, width, height);
      const tube = cylinder(setup.radius, setup.height, segments);
      const rotated = setup.angle ? rotateMesh(tube, "z", setup.angle * Math.PI / 180) : tube;
      verifyPair(a, translateMesh(rotated, setup.offset), setup.touching);
    });
  }
}

test("other curved and flat operand pairs satisfy the faceted reference", () => {
  const ball = sphere(6, 8, 4);
  const tube = cylinder(3, 14, 12);
  const box = translateMesh(cuboid(7, 8, 5), [4.1, 1.2, -0.8]);
  verifyPair(ball, translateMesh(sphere(5, 12, 6), [3.3, 0.7, -0.4]));
  verifyPair(tube, translateMesh(rotateMesh(cylinder(4, 9, 16), "z", 0.31), [2.1, 1.1, -1.3]));
  verifyPair(ball, box);
  verifyPair(tube, box);
});

test("cut two separate bores in a sphere, then restore one", () => {
  const ball = sphere(10, 8, 4);
  const tube = cylinder(1, 30, 8);
  const left = translateMesh(tube, [-3, 0, 0]);
  const right = translateMesh(tube, [3, 0, 0]);
  const original = faces(ball);
  const removed = (tool: TriangleMesh) => volume(faces(tool).map(support).reduce(clipCell, original));
  const remaining = volume(original) - removed(left);
  const once = difference(ball, left);
  solid(once, remaining, bounds(ball.vertices), "first bore");
  const twice = difference(once, right);
  solid(twice, remaining - removed(right), bounds(ball.vertices), "second bore");
  const plug = intersection(ball, right);
  solid(union(twice, plug), remaining, bounds(ball.vertices), "restored right bore");
});

test("convex clipping handles opposite cap contact and same-facing cylinder sides", () => {
  const tube = cylinder(3, 8, 32);
  const area = 32 * 9 * Math.sin(2 * Math.PI / 32) / 2;
  const touching = translateMesh(tube, [0, 8, 0]);
  const overlapping = translateMesh(tube, [0, 2, 0]);
  for (const [a, b] of [[tube, touching], [touching, tube]]) {
    solid(union(a, b), 16 * area, [-3, -4, -3, 3, 12, 3], "face-touching union");
    solid(intersection(a, b), 0, [], "face contact has no enclosed volume");
    solid(difference(a, b), 8 * area, bounds(a.vertices), "face contact leaves the volume intact");
  }
  for (const [a, b] of [[tube, overlapping], [overlapping, tube]]) {
    solid(union(a, b), 10 * area, [-3, -4, -3, 3, 6, 3], "union with coincident sides");
    solid(intersection(a, b), 6 * area, [-3, -2, -3, 3, 4, 3], "intersection with coincident sides");
  }
  solid(difference(tube, overlapping), 2 * area, [-3, -4, -3, 3, -2, 3], "lower remainder");
  solid(difference(overlapping, tube), 2 * area, [-3, 4, -3, 3, 6, 3], "upper remainder");
});

test("engine defaults retain containment and reject a cavity that touches its outer shell", () => {
  const ball = sphere();
  const tube = cylinder();
  for (const [a, b] of [[ball, tube], [tube, ball]]) {
    solid(union(a, b), volume(faces(tube)), bounds(tube.vertices), "enclosing cylinder");
    solid(intersection(a, b), volume(faces(ball)), bounds(ball.vertices), "contained sphere");
  }
  solid(difference(ball, tube), 0, [], "contained sphere minus enclosing cylinder");
  let error: unknown;
  try {
    difference(tube, ball);
  } catch (caught) {
    error = caught;
  }
  check(error instanceof CsgBooleanError && error.code === "UNSUPPORTED_TOPOLOGY",
    "A cavity touching its outer shell must report unsupported topology.");
});
