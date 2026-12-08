import {
  add,
  calculateFaceNormals,
  cone,
  countEdgeUsage,
  cross,
  dot,
  eulerCharacteristic,
  getTriangleVertices,
  hasClosedEdgeConnectivity,
  meshSurfaceArea,
  pyramid,
  scale,
  validateMesh,
} from "../geometry.ts";

const tolerance = 1e-10;

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  const actualText = JSON.stringify(actual);
  const expectedText = JSON.stringify(expected);
  if (actualText !== expectedText) {
    throw new Error(`${message}. Expected ${expectedText}, got ${actualText}.`);
  }
}

function assertClose(actual: number, expected: number, message: string): void {
  const allowedError = tolerance * Math.max(1, Math.abs(expected));
  if (!(Math.abs(actual - expected) <= allowedError)) {
    throw new Error(`${message}. Expected approximately ${expected}, got ${actual}.`);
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

test("cone and pyramid produce identical indexed meshes", () => {
  const mesh = cone(1, 2, 32);
  assertEqual(cone(), mesh, "Default cone");
  assertEqual(mesh, pyramid(32, 1, 2), "32-segment cone");
  assertEqual(cone(2.5, 6, 3), pyramid(3, 2.5, 6), "Custom dimensions and segment count");
});

test("the 32-segment cone is closed and all faces point outward", () => {
  const mesh = cone(1, 2, 32);
  const edges = countEdgeUsage(mesh);
  assertEqual(mesh.vertices.length, 34, "Vertex count");
  assertEqual(mesh.triangles.length, 64, "Triangle count");
  assertEqual(edges.size, 96, "Unique edge count");
  assertEqual([...edges.values()].filter(count => count === 1).length, 0, "Boundary edge count");
  assertEqual(hasClosedEdgeConnectivity(mesh), true, "Closed edge connectivity");
  assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
  assertEqual(validateMesh(mesh), [], "Validation issues");

  for (const [i, normal] of calculateFaceNormals(mesh).entries()) {
    const [a, b, c] = getTriangleVertices(mesh, mesh.triangles[i]);
    const centroid = scale(add(add(a, b), c), 1 / 3);
    assertEqual(dot(normal, centroid) > 0, true, `Triangle ${i} faces away from the origin`);
  }
});

test("cone forwards invalid dimensions to pyramid validation", () => {
  for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
    assertRangeError(() => cone(invalid, 2, 32), `Invalid radius ${invalid}`);
    assertRangeError(() => cone(1, invalid, 32), `Invalid height ${invalid}`);
  }
  for (const invalid of [2, 3.5, NaN, Infinity, -Infinity]) {
    assertRangeError(() => cone(1, 2, invalid), `Invalid segments ${invalid}`);
  }
});

test("a four-segment cone has the area and volume of a square pyramid", () => {
  const mesh = cone(2, 3, 4);
  const expectedRing = [[2, -1.5, 0], [0, -1.5, 2], [-2, -1.5, 0], [0, -1.5, -2]];
  for (const [i, point] of expectedRing.entries()) {
    for (const [axis, expected] of point.entries()) {
      assertClose(mesh.vertices[i][axis], expected, `Ring vertex ${i}, axis ${axis}`);
    }
  }
  assertEqual(mesh.vertices.slice(4), [[0, -1.5, 0], [0, 1.5, 0]], "Base center and apex");

  const baseArea = 8;
  const sideLength = Math.sqrt(8);
  const slantHeight = Math.hypot(3, sideLength / 2);
  assertClose(meshSurfaceArea(mesh), baseArea + 2 * sideLength * slantHeight, "Mesh surface area");

  let volume = 0;
  for (const triangle of mesh.triangles) {
    const [a, b, c] = getTriangleVertices(mesh, triangle);
    volume += dot(a, cross(b, c)) / 6;
  }
  assertClose(volume, baseArea * 3 / 3, "Signed volume");
});
