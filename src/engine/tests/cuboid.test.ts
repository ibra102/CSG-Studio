import {
  calculateFaceNormals,
  calculateTriangleNormal,
  countEdgeUsage,
  cube,
  cuboid,
  eulerCharacteristic,
  getTriangleVertices,
  hasClosedEdgeConnectivity,
  meshSurfaceArea,
  reverseTriangleWinding,
  triangleArea,
  validateMesh,
} from "../geometry.ts";
import type { TriangleMesh } from "../geometry.ts";

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  const actualText = JSON.stringify(actual);
  const expectedText = JSON.stringify(expected);
  if (actualText !== expectedText) {
    throw new Error(`${message}. Expected ${expectedText}, got ${actualText}.`);
  }
}

function assertRangeError(action: () => void, message: string): void {
  try {
    action();
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  throw new Error(`${message}. Expected a RangeError.`);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

test("side-2 cube has the expected counts, area, and outward normals", () => {
  const mesh = cube(2);
  const edgeCounts = countEdgeUsage(mesh);

  assertEqual(mesh.vertices.length, 8, "Vertex count");
  assertEqual(mesh.triangles.length, 12, "Triangle count");
  assertEqual(edgeCounts.size, 18, "Unique edge count");
  for (const [edge, count] of edgeCounts) {
    assertEqual(count, 2, `Uses of edge ${edge}`);
  }
  assertEqual(hasClosedEdgeConnectivity(mesh), true, "Closed edge connectivity");
  assertEqual(meshSurfaceArea(mesh), 24, "Surface area");
  assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
  assertEqual(validateMesh(mesh), [], "Validation issues");
  assertEqual(calculateFaceNormals(mesh), [
    [0, 0, -1], [0, 0, -1],
    [0, 0, 1], [0, 0, 1],
    [0, -1, 0], [0, -1, 0],
    [0, 1, 0], [0, 1, 0],
    [-1, 0, 0], [-1, 0, 0],
    [1, 0, 0], [1, 0, 0],
  ], "Triangle normals");
  assertEqual(cube(), mesh, "Default cube");
});

test("2×4×6 cuboid is centered and has the expected surface area", () => {
  const mesh = cuboid(2, 4, 6);

  assertEqual(mesh.vertices, [
    [-1, -2, -3], [1, -2, -3], [1, 2, -3], [-1, 2, -3],
    [-1, -2, 3], [1, -2, 3], [1, 2, 3], [-1, 2, 3],
  ], "Centered, ordered vertices");
  assertEqual(mesh.triangles, [
    [0, 3, 2], [0, 2, 1],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5],
  ], "Ordered triangles");
  assertEqual(meshSurfaceArea(mesh), 88, "Surface area");
  assertEqual(validateMesh(mesh), [], "Validation issues");
  assertEqual(cuboid({ width: 2, height: 4, depth: 6 }), mesh, "Existing cuboid options");
});

test("cuboid generation rejects invalid dimensions", () => {
  for (const invalidDimension of [0, -1, NaN, Infinity, -Infinity]) {
    assertRangeError(() => cuboid(invalidDimension, 2, 2), `Invalid width ${invalidDimension}`);
    assertRangeError(() => cuboid(2, invalidDimension, 2), `Invalid height ${invalidDimension}`);
    assertRangeError(() => cuboid(2, 2, invalidDimension), `Invalid depth ${invalidDimension}`);
    assertRangeError(() => cube(invalidDimension), `Invalid cube size ${invalidDimension}`);
  }
});

test("cube areas and normals remain accurate over widely different scales", () => {
  for (const size of [1e-155, 1e-100, 1e100]) {
    const mesh = cube(size);
    const expectedArea = 6 * size ** 2;
    const relativeError = Math.abs(meshSurfaceArea(mesh) / expectedArea - 1);
    assertEqual(relativeError < 1e-12, true, `Relative surface area error for side ${size}`);
    assertEqual(calculateTriangleNormal(mesh, 0), [0, 0, -1], `Face normal for side ${size}`);
    assertEqual(validateMesh(mesh), [], `Validation issues for side ${size}`);
  }
});

test("reversing winding flips a triangle normal and leaves the input intact", () => {
  const mesh = cube();
  const originalTriangle = mesh.triangles[0];
  const reversedTriangle = reverseTriangleWinding(originalTriangle);

  assertEqual(originalTriangle, [0, 3, 2], "Original winding");
  assertEqual(reversedTriangle, [0, 2, 3], "Reversed winding");
  mesh.triangles[0] = reversedTriangle;
  assertEqual(calculateTriangleNormal(mesh, 0), [0, 0, 1], "Reversed normal");
});

test("removing one triangle creates three boundary edges", () => {
  const mesh = cube();
  mesh.triangles.shift();

  assertEqual(hasClosedEdgeConnectivity(mesh), false, "Closed edge connectivity");
  const issues = validateMesh(mesh);
  assertEqual(issues.map((issue) => issue.code), [
    "BOUNDARY_EDGE", "BOUNDARY_EDGE", "BOUNDARY_EDGE",
  ], "Validation codes");

  const boundaryEdges = issues.map((issue) => JSON.stringify(issue.edge)).sort();
  assertEqual(boundaryEdges, ["[0,2]", "[0,3]", "[2,3]"], "Boundary edges");
});

test("collinear vertices make a zero-area triangle", () => {
  const mesh: TriangleMesh = {
    vertices: [[0, 0, 0], [1, 1, 1], [2, 2, 2]],
    triangles: [[0, 1, 2]],
  };
  const issues = validateMesh(mesh);

  assertEqual(triangleArea(mesh, 0), 0, "Triangle area");
  assertEqual(calculateTriangleNormal(mesh, 0), [0, 0, 0], "Triangle normal");
  assertEqual(issues.some((issue) =>
    issue.code === "DEGENERATE_TRIANGLE" && issue.triangleIndex === 0
  ), true, "Degenerate triangle issue");
});

test("invalid vertex indices are rejected and reported", () => {
  for (const invalidIndex of [-1, 3, 1.5, NaN]) {
    const mesh: TriangleMesh = {
      vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
      triangles: [[0, 1, invalidIndex]],
    };

    assertRangeError(
      () => getTriangleVertices(mesh, mesh.triangles[0]),
      `Invalid vertex index ${invalidIndex}`,
    );
    const issues = validateMesh(mesh);
    assertEqual(issues.map((issue) => issue.code), ["INVALID_VERTEX_INDEX"], "Validation codes");
    assertEqual(issues[0].triangleIndex, 0, "Invalid triangle index");
  }
});

test("a repeated side in one triangle counts as one use", () => {
  const mesh: TriangleMesh = {
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
    triangles: [[0, 0, 1], [0, 0, 2]],
  };

  assertEqual(countEdgeUsage(mesh).get("0-1"), 1, "Uses of edge 0-1");
  assertEqual(hasClosedEdgeConnectivity(mesh), false, "Closed edge connectivity");
});

test("adding a duplicate triangle creates three non-manifold edges", () => {
  const mesh = cube();
  mesh.triangles.push(mesh.triangles[0]);

  assertEqual(hasClosedEdgeConnectivity(mesh), false, "Closed edge connectivity");
  assertEqual(validateMesh(mesh).map((issue) => issue.code), [
    "DUPLICATE_TRIANGLE",
    "NON_MANIFOLD_EDGE", "NON_MANIFOLD_EDGE", "NON_MANIFOLD_EDGE",
    "NON_MANIFOLD_VERTEX", "NON_MANIFOLD_VERTEX", "NON_MANIFOLD_VERTEX",
  ], "Validation codes");
});

test("unreferenced vertices do not affect the Euler characteristic", () => {
  const mesh = cube();
  mesh.vertices.push([10, 10, 10]);

  assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
  assertEqual(hasClosedEdgeConnectivity({ vertices: mesh.vertices, triangles: [] }), false,
    "Closed edge connectivity with no triangles");
});
