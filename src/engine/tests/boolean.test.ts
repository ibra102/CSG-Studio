import {
  CsgBooleanError, calculateTriangleNormal, cone, cube, cuboid, cylinder, difference, eulerCharacteristic, getBoundingBox, getConnectedComponents,
  getEdgeIncidence, getNonManifoldVertices, hasConsistentWinding, intersection, meshSignedVolume,
  planeFromPoints, pyramid, reverseTriangleWinding, rotateMesh, sphere, translateMesh, union, validateMesh,
  splitConvexPolygon,
} from "../geometry.ts";
import type { BooleanErrorCode, Point3D, TriangleMesh } from "../geometry.ts";
import { BooleanBudget } from "../csg/budget.ts";
import { BspContext, BspTree } from "../csg/bsp.ts";
import { reconstructMesh } from "../csg/reconstruct.ts";
import { meshPolygons } from "../csg/solid.ts";
import { createConvexPolygon, createExactPolygonSplitContext, createPolygonVertex, polygonPosition } from "../mesh/polygon.ts";
import { exactKey } from "../math/homogeneous.ts";
import { orient2D } from "../math/predicates.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function equal(actual: unknown, expected: unknown): void {
  check(JSON.stringify(actual) === JSON.stringify(expected),
    `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
}

function close(actual: number, expected: number): void {
  check(Math.abs(actual - expected) <= 1e-11 * Math.max(1, Math.abs(expected)),
    `Expected ${expected}, got ${actual}.`);
}

function rejects(action: () => unknown, code: BooleanErrorCode): void {
  try {
    action();
  } catch (error) {
    if (error instanceof CsgBooleanError && error.code === code) return;
    throw error;
  }
  throw new Error(`Expected Boolean error ${code}.`);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

const empty: TriangleMesh = { vertices: [], triangles: [] };
const box = cube();

function solid(mesh: TriangleMesh, volume: number, components = 1): TriangleMesh {
  equal(validateMesh(mesh), []);
  close(meshSignedVolume(mesh), volume);
  equal(getConnectedComponents(mesh).length, components);
  check([...getEdgeIncidence(mesh).values()].every(edge => edge.incidents.length === 2), "Closed edge incidence.");
  equal(getNonManifoldVertices(mesh), []);
  check(hasConsistentWinding(mesh), "Consistent winding.");
  equal(new Set(mesh.triangles.flat()).size, mesh.vertices.length);
  return mesh;
}

test("overlapping cubes produce closed union, intersection and ordered differences", () => {
  const shifted = translateMesh(box, [1, 0, 0]);
  const combined = solid(union(box, shifted), 12);
  const overlap = solid(intersection(box, shifted), 4);
  const left = solid(difference(box, shifted), 4);
  const right = solid(difference(shifted, box), 4);
  check(left.vertices.every(([x]) => x <= 0) && right.vertices.every(([x]) => x >= 1), "Difference order changes the retained slab.");
  check(overlap.vertices.every(([x]) => x >= 0 && x <= 1), "Intersection is the shared slab.");
  close(meshSignedVolume(combined) + meshSignedVolume(overlap), 16);
});

test("disjoint cubes retain two independent union components and no intersection", () => {
  const shifted = translateMesh(box, [3, 0, 0]);
  solid(union(box, shifted), 16, 2);
  equal(intersection(box, shifted), empty);
  equal(difference(box, shifted), box);
});

test("identical meshes return independent copies and empty difference", () => {
  const other = cube();
  const combined = solid(union(box, other), 8);
  const overlap = solid(intersection(box, other), 8);
  equal(combined, box);
  equal(overlap, box);
  equal(difference(box, other), empty);
  check(combined.vertices[0] !== box.vertices[0] && overlap.triangles[0] !== box.triangles[0], "Identity results own tuples.");
  const reindexed: TriangleMesh = { vertices: [...box.vertices].reverse(), triangles: box.triangles.map(([a, b, c]) =>
    [7 - b, 7 - c, 7 - a]).reverse() as TriangleMesh["triangles"] };
  solid(union(box, reindexed), 8);
  solid(intersection(box, reindexed), 8);
  equal(difference(box, reindexed), empty);
});

test("face-sharing union removes the internal interface and contact contributes no volume", () => {
  const shifted = translateMesh(box, [2, 0, 0]);
  const combined = solid(union(box, shifted), 16);
  check(combined.triangles.every(face => !face.every(index => combined.vertices[index][0] === 1)),
    "There must be no internal face on x = 1.");
  equal(intersection(box, shifted), empty);
  equal(difference(box, shifted), box);
  const partialContact = translateMesh(box, [2, 1, 0]);
  solid(union(box, partialContact), 16);
  equal(intersection(box, partialContact), empty);
  equal(difference(box, partialContact), box);
});

test("edge and point contact cannot become a successful non-manifold union", () => {
  for (const offset of [[2, 2, 0], [2, 2, 2]] as const) {
    const touching = translateMesh(box, offset);
    equal(intersection(box, touching), empty);
    equal(difference(box, touching), box);
    rejects(() => union(box, touching), "UNSUPPORTED_TOPOLOGY");
    rejects(() => union(touching, box), "UNSUPPORTED_TOPOLOGY");
  }
});

test("concentric containment preserves inward winding on the cavity", () => {
  const outer = cube(4);
  solid(union(outer, box), 64);
  solid(intersection(outer, box), 8);
  const cavity = solid(difference(outer, box), 56, 2);
  const componentVolumes = getConnectedComponents(cavity).map(indices => meshSignedVolume({
    vertices: cavity.vertices, triangles: indices.map(i => cavity.triangles[i]),
  })).sort((a, b) => a - b);
  equal(componentVolumes, [-8, 64]);
  for (const [index, triangle] of cavity.triangles.entries()) {
    if (!triangle.every(i => cavity.vertices[i].every(value => Math.abs(value) <= 1))) continue;
    const normal = calculateTriangleNormal(cavity, index);
    check(normal.reduce((sum, axis, i) => sum + axis * cavity.vertices[triangle[0]][i], 0) < 0,
      "Cavity normals point toward the cavity interior.");
  }
  equal(difference(box, outer), empty);
  solid(union(cavity, box), 64);
});

test("empty operands obey regularized identities and copy retained inputs", () => {
  equal(union(empty, empty), empty);
  equal(union(empty, box), box);
  const copy = union(box, empty);
  equal(copy, box);
  check(copy !== box && copy.vertices[0] !== box.vertices[0] && copy.triangles[0] !== box.triangles[0], "Deep copy.");
  equal(intersection(box, empty), empty);
  equal(intersection(empty, box), empty);
  equal(difference(box, empty), box);
  equal(difference(empty, box), empty);
});

test("coplanar partial overlap has deterministic volumes and manifold output on frozen inputs", () => {
  const freeze = (mesh: TriangleMesh) => Object.freeze({
    vertices: Object.freeze(mesh.vertices.map(point => Object.freeze(point))),
    triangles: Object.freeze(mesh.triangles.map(face => Object.freeze(face))),
  });
  const a = freeze(cube());
  const b = freeze(translateMesh(cube(), [1, 1, 0]));
  const snapshot = JSON.stringify([a, b]);
  for (const [operation, volume] of [[union, 14], [intersection, 2], [difference, 6]] as const) {
    const result = solid(operation(a, b, { tolerance: 0 }), volume);
    equal(operation(a, b, { tolerance: 0 }), result);
  }
  equal(JSON.stringify([a, b]), snapshot);
});

test("conformance inserts a shared T vertex into an originally unsplit neighbor face", () => {
  const budget = new BooleanBudget({});
  const [face, ...rest] = meshPolygons(box, budget);
  const original = face.vertices[0].source;
  check(original && face.vertices.some(vertex => rest.some(neighbor => neighbor.vertices.includes(vertex))),
    "Input face conversion shares indexed handles across faces.");
  check(meshPolygons(box, budget)[0].vertices[0].source?.operand !== original.operand, "Distinct source namespaces.");
  const [first, second, third] = face.vertices;
  const midpointHandle = createPolygonVertex([0, 0, -1]);
  // Two ridges of different heights meet the unsplit diagonal at a true boundary vertex.
  const fragments = [
    { boundary: [first, second, midpointHandle], tip: createPolygonVertex([-0.5, 0, -1.25]) },
    { boundary: [second, third, midpointHandle], tip: createPolygonVertex([0, 0.5, -1.5]) },
  ].flatMap(({ boundary, tip }) =>
    boundary.map((vertex, i) => createConvexPolygon([vertex, boundary[(i + 1) % 3], tip])));
  const rebuilt = solid(reconstructMesh([...fragments, ...rest], budget), 8 + (0.25 + 0.5) / 3);
  const midpoint = rebuilt.vertices.findIndex(([x, y, z]) => x === 0 && y === 0 && z === -1);
  const a = rebuilt.vertices.findIndex(([x, y, z]) => x === -1 && y === -1 && z === -1);
  const b = rebuilt.vertices.findIndex(([x, y, z]) => x === 1 && y === 1 && z === -1);
  const involving = [...getEdgeIncidence(rebuilt).values()].map(edge => edge.edge);
  check(midpoint >= 0 && involving.some(edge => edge.includes(a) && edge.includes(midpoint)) &&
    involving.some(edge => edge.includes(b) && edge.includes(midpoint)), "Both conformed subedges must exist.");
  check(!involving.some(edge => edge.includes(a) && edge.includes(b)), "Unsplit diagonal must be replaced.");
});

test("detectable invalid operands, ambiguity, and resource exhaustion report typed errors", () => {
  const open = { ...box, triangles: box.triangles.slice(1) };
  rejects(() => union(open, empty), "INVALID_OPERAND");
  rejects(() => difference(box, { ...box, triangles: [...box.triangles, box.triangles[0]] }), "INVALID_OPERAND");
  rejects(() => intersection(box, { ...box, triangles: box.triangles.map(reverseTriangleWinding) }), "INVALID_OPERAND");
  const shifted = translateMesh(box, [1, 0, 0]);
  rejects(() => union(box, shifted, { maxDepth: 1 }), "RESOURCE_LIMIT");
  rejects(() => union(box, shifted, { maxFragments: 12 }), "RESOURCE_LIMIT");
  rejects(() => union(box, shifted, { maxWork: 10 }), "RESOURCE_LIMIT");
  rejects(() => union(box, translateMesh(box, [1, 1e-6, 0]), { tolerance: 1e-4 }), "AMBIGUOUS_GEOMETRY");
});

test("empty BSP inversion exchanges all-exterior and all-interior clipping", () => {
  const budget = new BooleanBudget({});
  const tree = new BspTree(new BspContext(0, budget));
  const polygons = meshPolygons(box, budget);
  equal(tree.clipPolygons(polygons), polygons);
  tree.invert();
  equal(tree.clipPolygons(polygons), []);
  tree.invert();
  equal(tree.clipPolygons(polygons), polygons);
});

test("representative rotated cuboid operations satisfy analytic area-derived volumes", () => {
  const angle = 0.37;
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  const shared = 4 - 2 * (sine + cosine - 1) ** 2 / (sine * cosine);
  const rotated = rotateMesh(cuboid(2, 1, 2), "y", angle);
  solid(intersection(box, rotated), shared);
  solid(union(box, rotated), 12 - shared);
  solid(difference(box, rotated), 8 - shared);
});

function polygonArea(radius: number, segments: number): number {
  return segments * radius ** 2 * Math.sin(2 * Math.PI / segments) / 2;
}

test("four-, eight-, and sixteen-segment through cylinders have analytical volumes and closed boundaries", () => {
  for (const segments of [4, 8, 16]) {
    const pipe = cylinder(0.7, 3, segments);
    equal(getBoundingBox(pipe), { min: [-0.7, -1.5, -0.7], max: [0.7, 1.5, 0.7] });
    const base = polygonArea(0.7, segments);
    const combined = solid(union(box, pipe), 8 + base);
    const shared = solid(intersection(box, pipe), 2 * base);
    const remainder = solid(difference(box, pipe), 8 - 2 * base);
    equal([eulerCharacteristic(combined), eulerCharacteristic(shared), eulerCharacteristic(remainder)], [2, 2, 0]);
    equal(getBoundingBox(shared), { min: [-0.7, -1, -0.7], max: [0.7, 1, 0.7] });
    check(shared.vertices.every(([x, , z]) => Math.hypot(x, z) <= 0.7 + Number.EPSILON), "Intersection remains within pipe radius.");
    const planeFaces = remainder.triangles.filter(face => face.every(i => remainder.vertices[i][1] === 1));
    check(planeFaces.length > 0, "The annular top is retained.");
    const topArea = planeFaces.reduce((area, face) => {
      const [a, b, c] = face.map(i => remainder.vertices[i]);
      return area + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
    }, 0);
    close(topArea, 4 - base);
  }
});

test("sphere, cone and pyramid partial overlaps preserve bounds, symmetry under swapping, and volume identities", () => {
  for (const operand of [
    translateMesh(sphere(0.7, 8, 4), [0.7, 0.1, 0.1]),
    translateMesh(cone(0.65, 1.6, 6), [0.65, 0.13, 0.2]),
    translateMesh(pyramid(4, 0.7, 1.5), [0.7, 0.14, 0.1]),
  ]) {
    const operandVolume = meshSignedVolume(operand);
    const shared = intersection(box, operand);
    const overlap = meshSignedVolume(shared);
    check(overlap > 0 && overlap < operandVolume, "Operand crosses the box boundary.");
    solid(shared, overlap);
    const swapped = solid(intersection(operand, box), overlap);
    check(shared.vertices.every(([x, y, z]) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1),
      "Intersection remains inside the cube.");
    equal(getBoundingBox(swapped), getBoundingBox(shared));
    const combined = solid(union(box, operand), 8 + operandVolume - overlap);
    equal(getBoundingBox(combined)?.max[0], getBoundingBox(operand)?.max[0]);
    const remainder = solid(difference(box, operand), 8 - overlap);
    equal(getBoundingBox(remainder), getBoundingBox(box));
  }
});

test("tilted cylinder operations match the oblique slab length and preserve a through-hole", () => {
  const radius = 0.55;
  const angle = 0.24;
  const tilted = rotateMesh(cylinder(radius, 3, 8), "z", angle);
  const base = polygonArea(radius, 8);
  const overlap = 2 * base / Math.cos(angle);
  solid(union(box, tilted), 8 + 3 * base - overlap);
  solid(intersection(box, tilted), overlap);
  equal(eulerCharacteristic(solid(difference(box, tilted), 8 - overlap)), 0);
});

test("consecutive Boolean results can cut two distinct holes and restore either one", () => {
  const radius = 0.3;
  const base = polygonArea(radius, 8);
  const left = translateMesh(cylinder(radius, 3, 8), [-0.5, 0, 0]);
  const right = translateMesh(cylinder(radius, 3, 8), [0.5, 0, 0]);
  const once = solid(difference(box, left), 8 - 2 * base);
  const twice = solid(difference(once, right), 8 - 4 * base);
  const copied: TriangleMesh = JSON.parse(JSON.stringify(once));
  solid(difference(copied, right), 8 - 4 * base);
  equal(eulerCharacteristic(twice), -2);
  equal(difference(twice, right), twice);
  equal(intersection(twice, left), empty);
  const plug = intersection(box, left);
  const restored = solid(union(twice, plug), 8 - 2 * base);
  equal(eulerCharacteristic(restored), 0);
});

test("exact crossings agree along opposite traversals even when rounded points leave the rational edge", () => {
  const plane = planeFromPoints([1, 0, 0], [1, 1, 0], [1, 0, 1]);
  const budget = new BooleanBudget({});
  const cut = createExactPolygonSplitContext(plane, 1e-14, bits => budget.exact(bits));
  const a = createPolygonVertex([0, 0, 0]);
  const b = createPolygonVertex([3, 1, 0]);
  const upper = createConvexPolygon([a, b, createPolygonVertex([0, 1, 0])]);
  const lower = createConvexPolygon([b, a, createPolygonVertex([0, -1, 0])]);
  const crossings = [upper, lower].map(polygon => {
    const split = splitConvexPolygon(polygon, cut);
    check(split.kind === "spanning", "Expected a crossing.");
    return split.front.vertices.find(vertex => vertex.intersection?.edge.includes(a) && vertex.intersection.edge.includes(b));
  });
  const [first, second] = crossings;
  check(first && first === second, "Opposite directions reuse the same handle.");
  equal(exactKey(polygonPosition(first)), "3,1,0,3");
  check(orient2D([0, 0], [3, 1], [first.point[0], first.point[1]]) !== 0, "Binary64 rounding leaves the exact edge.");
  rejects(() => intersection(box, cylinder(0.7, 3, 8), { tolerance: 0 }), "AMBIGUOUS_GEOMETRY");
});

test("nearby distinct shells stay separate and overlapping AABBs require a narrow-phase decision", () => {
  const shifted = translateMesh(box, [2 + 1e-7, 0, 0]);
  solid(union(box, shifted, { tolerance: 1e-4 }), 16, 2);
  const faces: TriangleMesh["triangles"] = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const a: Point3D[] = [[0, 0, 0], [2, 0, 0], [0, 2, 0], [0, 0, 2]];
  const b: Point3D[] = [[2, 2, 2], [0.5, 2, 2], [2, 0.5, 2], [2, 2, 0.5]];
  const two: TriangleMesh = {
    vertices: [...a, ...b],
    triangles: [...faces, ...faces.map(([i, j, k]): [number, number, number] => [i + 4, k + 4, j + 4])],
  };
  solid(union(two, empty), (2 ** 3 + 1.5 ** 3) / 6, 2);
  const intersecting = { ...two, vertices: [...a, ...b.map(([x, y, z]): Point3D => [x - 1, y - 1, z - 1])] };
  rejects(() => union(intersecting, empty), "UNSUPPORTED_TOPOLOGY");
});

test("frozen cylinder cuts keep a real gap smaller than the configured tolerance", () => {
  const freeze = (mesh: TriangleMesh) => Object.freeze({
    vertices: Object.freeze(mesh.vertices.map(point => Object.freeze(point))),
    triangles: Object.freeze(mesh.triangles.map(face => Object.freeze(face))),
  });
  const radius = 0.25;
  const gap = 1e-7;
  const options = { tolerance: 1e-5 };
  const offset = radius + gap / 2;
  const left = freeze(translateMesh(cylinder(radius, 3, 8), [-offset, 0, 0]));
  const right = freeze(translateMesh(cylinder(radius, 3, 8), [offset, 0, 0]));
  const cubeInput = freeze(cube());
  const snapshot = JSON.stringify([cubeInput, left, right]);
  const first = difference(cubeInput, left, options);
  const result = solid(difference(first, right, options), 8 - 4 * polygonArea(radius, 8));
  equal(eulerCharacteristic(result), -2);
  check(result.vertices.some(([x]) => Math.abs(x + gap / 2) < 1e-15) &&
    result.vertices.some(([x]) => Math.abs(x - gap / 2) < 1e-15), "Both sides of the narrow bridge survive.");
  equal(difference(first, right, options), result);
  equal(JSON.stringify([cubeInput, left, right]), snapshot);
});

test("narrow-phase validation rejects a locally manifold self-intersection", () => {
  const folded = cube();
  folded.vertices[0] = [-2, -2, 2];
  equal(validateMesh(folded), []);
  check(meshSignedVolume(folded) > 0, "Positive signed volume alone cannot certify a solid.");
  rejects(() => union(folded, empty), "INVALID_OPERAND");
});

test("shell parity permits an outward island inside a cavity and rejects same-facing nested shells", () => {
  const joined = (...parts: TriangleMesh[]): TriangleMesh => {
    const mesh: TriangleMesh = { vertices: [], triangles: [] };
    for (const part of parts) {
      const base = mesh.vertices.length;
      mesh.vertices.push(...part.vertices);
      mesh.triangles.push(...part.triangles.map(([a, b, c]): [number, number, number] => [a + base, b + base, c + base]));
    }
    return mesh;
  };
  const outer = cube(6);
  const inner = cube(4);
  rejects(() => union(joined(outer, inner), empty), "INVALID_OPERAND");
  inner.triangles = inner.triangles.map(reverseTriangleWinding);
  solid(union(joined(outer, inner, cube()), empty), 216 - 64 + 8, 3);
});
