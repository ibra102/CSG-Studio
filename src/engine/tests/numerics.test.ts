import {
  add, arePointsNear, calculateTriangleNormal, cone, cross, cube, cuboid, cylinder, dot,
  generateCuboidVertices, generateCylinderBottomTriangles, generateCylinderSideTriangles,
  generateCylinderTopTriangles, generateCylinderVertices, generatePyramidBaseTriangles,
  generatePyramidBaseVertices, generatePyramidSideTriangles, generatePyramidVertices,
  generateSphereTriangles, generateSphereVertices, getBoundingBox, length,
  meshSignedVolume, meshSurfaceArea, normalize, pointDistance, pyramid, scale, sphere, subtract,
  triangleArea, validateMesh, MAX_PRIMITIVE_DIMENSION, MIN_PRIMITIVE_DIMENSION, MAX_RADIAL_SEGMENTS,
} from "../geometry.ts";
import type { Triangle, TriangleMesh } from "../geometry.ts";

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertRangeError(action: () => unknown, message: string): void {
  try {
    action();
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  throw new Error(`Expected RangeError for ${message}.`);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

test("cube(1e200) rejects the dimension before constructing a mesh", () => {
  assertRangeError(() => cube(1e200), "cube(1e200)");
});

test("dimension limits apply to constructors and public vertex generators", () => {
  for (const dimension of [NaN, Infinity, -Infinity, 0, -1, 1e-160, 1e101]) {
    const calls = [
      () => cuboid({ width: dimension }), () => cylinder(1, dimension),
      () => sphere({ radius: dimension }), () => pyramid({ height: dimension }), () => cone(dimension),
      () => generateCuboidVertices(1, 1, dimension),
      () => generateCylinderVertices(dimension, 1, 4),
      () => generateSphereVertices(dimension, 4, 3),
      () => generatePyramidBaseVertices(4, dimension, 1),
      () => generatePyramidVertices(4, 1, dimension),
    ];
    for (const run of calls) assertRangeError(run, `dimension ${dimension}`);
  }
  for (const primitive of [cuboid, sphere, pyramid]) {
    assertRangeError(() => Reflect.apply(primitive, undefined, [null]), "null primitive argument");
  }
  assertRangeError(() => Reflect.apply(cuboid, undefined, [{ width: null }]), "null width");
  assertRangeError(() => Reflect.apply(sphere, undefined, [{ widthSegments: null }]), "null segments");
  assertRangeError(() => Reflect.apply(pyramid, undefined, [{ radius: null }]), "null radius");

  for (const size of [MIN_PRIMITIVE_DIMENSION, MAX_PRIMITIVE_DIMENSION]) {
    check(validateMesh(cube(size)).length === 0, `Cube at limit ${size} must validate.`);
  }
  const largeVolume = meshSignedVolume(cube(MAX_PRIMITIVE_DIMENSION));
  check(Math.abs(largeVolume / 1e300 - 1) <= 1e-12, "Large cube volume remains finite and accurate.");
});

test("invalid or excessive tessellation is rejected at allocating entry points", () => {
  for (const segments of [NaN, Infinity, -1, 1, 3.5, MAX_RADIAL_SEGMENTS + 1, Number.MAX_SAFE_INTEGER]) {
    const calls = [
      () => cylinder(1, 1, segments), () => pyramid(segments), () => cone(1, 1, segments),
      () => sphere(1, segments, 3), () => sphere(1, 4, segments),
      () => generateCylinderVertices(1, 1, segments),
      () => generateCylinderSideTriangles(segments),
      () => generateCylinderBottomTriangles(segments),
      () => generateCylinderTopTriangles(segments),
      () => generatePyramidBaseVertices(segments, 1, 1),
      () => generatePyramidBaseTriangles(segments),
      () => generatePyramidSideTriangles(segments),
      () => generateSphereVertices(1, segments, 3),
      () => generateSphereTriangles(4, segments),
    ];
    for (const run of calls) assertRangeError(run, `segment count ${segments}`);
  }

  assertRangeError(() => sphere(1, 256, 258), "sphere budget");
  assertRangeError(() => generateSphereTriangles(256, 258), "sphere triangle generator budget");
  assertRangeError(() => generateSphereVertices(1, 256, 258), "sphere vertex generator budget");
  check(generateSphereTriangles(256, 257).length === 131_072, "Exact sphere budget is allowed.");
  check(generateCylinderVertices(1, 1, MAX_RADIAL_SEGMENTS).length === 8194,
    "Exact radial limit is allowed.");
});

test("normalization handles zero, subnormal, and maximum finite vectors", () => {
  check(normalize([0, 0, 0]).every(component => component === 0), "Zero normal must be zero.");
  const expected = Math.SQRT1_2;
  for (const magnitude of [Number.MIN_VALUE, Number.MAX_VALUE]) {
    const normal = normalize([magnitude, -magnitude, 0]);
    check(Math.abs(normal[0] - expected) <= 1e-15 && Math.abs(normal[1] + expected) <= 1e-15 &&
      normal[2] === 0, `Inaccurate normal at magnitude ${magnitude}.`);
  }
  assertRangeError(() => normalize([NaN, 1, 0]), "NaN vector");
  assertRangeError(() => normalize([0, Infinity, 0]), "infinite vector");
});

test("vector arithmetic reports non-finite results", () => {
  const large: [number, number, number] = [Number.MAX_VALUE, Number.MAX_VALUE, 0];
  const calls = [
    () => add(large, large), () => subtract(large, [-Number.MAX_VALUE, 0, 0]),
    () => scale(large, 2), () => dot(large, [2, 1, 0]), () => dot(large, [2, -2, 0]),
    () => cross(large, [2, 2, 0]), () => length(large),
  ];
  for (const run of calls) assertRangeError(run, "overflowing vector calculation");
});

test("non-finite vertices are reported even when unused", () => {
  const mesh = cube();
  mesh.vertices[0][0] = NaN;
  mesh.vertices[1][1] = Infinity;
  mesh.vertices.push([0, 0, -Infinity]);

  const invalidVertices = validateMesh(mesh)
    .filter(issue => issue.code === "NON_FINITE_VERTEX_COORDINATE")
    .map(issue => issue.vertexIndex);
  check(JSON.stringify(invalidVertices) === "[0,1,8]", "All invalid coordinates must be reported.");
  const calls = [
    () => getBoundingBox(mesh), () => triangleArea(mesh, 0), () => meshSurfaceArea(mesh),
    () => calculateTriangleNormal(mesh, 0), () => meshSignedVolume(mesh),
  ];
  for (const run of calls) assertRangeError(run, "measurement on malformed geometry");
});

test("overflow in geometry calculations is reported for finite coordinates", () => {
  const mesh: TriangleMesh = {
    vertices: [[0, 0, 0], [1e200, 0, 0], [0, 1e200, 0]],
    triangles: [[0, 1, 2]],
  };
  const issues = validateMesh(mesh);
  check(issues.filter(issue => issue.code === "UNSUPPORTED_VERTEX_COORDINATE").length === 2,
    "Both finite out-of-range vertices must be reported.");
  check(issues.some(issue => issue.code === "NON_FINITE_TRIANGLE_GEOMETRY" && issue.triangleIndex === 0),
    "An overflowing cross product must be reported.");
  assertRangeError(() => triangleArea(mesh, 0), "overflowing triangle area");
  assertRangeError(() => calculateTriangleNormal(mesh, 0), "overflowing triangle normal");
});

test("degeneracy is invariant under all six permutations of each spatial triangle", () => {
  const permutations: Triangle[] = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]];
  const cases: { name: string; vertices: TriangleMesh["vertices"]; degenerate: boolean }[] = [
    { name: "audit fixture", vertices: [[0, 0, 0], [1, 1, 0], [1, 1 + Number.EPSILON, 0]], degenerate: true },
    { name: "thin with resolved cross", vertices: [[0, 0, 0], [1, 1, 0], [0, 1e-100, 0]], degenerate: false },
    { name: "exactly collinear", vertices: [[0, 0, 0], [1, 1, 1], [2, 2, 2]], degenerate: true },
    { name: "area underflows", vertices: [[0, 0, 0], [1e-200, 0, 0], [0, 1e-200, 0]], degenerate: true },
  ];
  for (const { name, vertices, degenerate } of cases) {
    for (const triangle of permutations) {
      const issues = validateMesh({ vertices, triangles: [triangle] });
      check(issues.some(issue => issue.code === "DEGENERATE_TRIANGLE") === degenerate,
        `${name} has unexpected degeneracy for ${triangle.join(",")}.`);
    }
  }
});

test("invalid top-level mesh containers return a structured issue", () => {
  for (const input of [
    undefined, null, true, 7, "mesh", [], {}, { vertices: [] }, { triangles: [] },
    { vertices: {}, triangles: [] }, { vertices: [], triangles: null },
    { vertices: new Float64Array(), triangles: [] },
  ]) {
    const issues = validateMesh(input);
    check(issues.length === 1 && issues[0].code === "INVALID_MESH_CONTAINER",
      "A malformed mesh container must yield a single container issue.");
    check(issues[0].vertexIndex === undefined && issues[0].triangleIndex === undefined,
      "Container issues have no entry index.");
  }
  check(validateMesh({ vertices: [], triangles: [] }).length === 0, "The empty mesh is a valid container.");
  check(validateMesh({ vertices: [null], triangles: [] })[0].code === "NON_FINITE_VERTEX_COORDINATE",
    "Malformed entries inside supported containers still get entry-specific diagnostics.");
});

test("distance and proximity use a caller-supplied inclusive tolerance in model units", () => {
  check(pointDistance([1, 2, 3], [4, 6, 3]) === 5, "Distance is the Euclidean norm.");
  check(arePointsNear([1, 2, 3], [4, 6, 3], 5), "The tolerance boundary is inclusive.");
  check(!arePointsNear([1, 2, 3], [4, 6, 3], 4.99), "Distance outside tolerance fails.");
  check(arePointsNear([1, 2, 3], [1, 2, 3], 0), "Zero tolerance accepts equal positions.");
  check(!arePointsNear([0, 0, 0], [Number.MIN_VALUE, 0, 0], 0), "Zero tolerance preserves subnormal distances.");
  check(pointDistance([-1e100, 0, 0], [1e100, 0, 0]) === 2e100, "Opposite coordinate bounds.");
  for (const tolerance of [-1, NaN, Infinity, -Infinity]) {
    assertRangeError(() => arePointsNear([0, 0, 0], [1, 0, 0], tolerance), "invalid distance tolerance");
  }
  assertRangeError(() => pointDistance([NaN, 0, 0], [1, 0, 0]), "non-finite point");
  assertRangeError(() => arePointsNear([1e101, 0, 0], [1, 0, 0], 1e101), "unsupported point");
});
