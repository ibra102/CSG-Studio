import {
  add,
  calculateFaceNormals,
  countEdgeUsage,
  dot,
  eulerCharacteristic,
  generatePyramidBaseTriangles,
  generatePyramidBaseVertices,
  generatePyramidSideTriangles,
  generatePyramidVertices,
  getTriangleVertices,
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

test("the square pyramid orders perimeter vertices, center, apex, and both fans", () => {
  const perimeter = generatePyramidBaseVertices(4, 1, 2);
  const expectedPerimeter = [[1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1]];
  assertEqual(perimeter.length, 4, "Perimeter vertex count");
  for (const [i, point] of perimeter.entries()) {
    for (const [axis, coordinate] of point.entries()) {
      assertClose(coordinate, expectedPerimeter[i][axis], `Vertex ${i}, axis ${axis}`);
    }
  }

  const base = [[4, 0, 1], [4, 1, 2], [4, 2, 3], [4, 3, 0]];
  const sides = [[0, 5, 1], [1, 5, 2], [2, 5, 3], [3, 5, 0]];
  const vertices = [...perimeter, [0, -1, 0], [0, 1, 0]];
  assertEqual(generatePyramidBaseTriangles(4), base, "Base fan");
  assertEqual(generatePyramidSideTriangles(4), sides, "Side triangles");
  assertEqual(generatePyramidVertices(4, 1, 2), vertices, "Complete vertices");
  assertEqual(pyramid(), { vertices, triangles: [...base, ...sides] }, "Default mesh");
});

for (const [n, radius, height] of [[3, 1, 2], [4, 1, 2], [6, 1, 2], [5, 2.5, 3.5]]) {
  test(`${n}-sided pyramid (radius ${radius}, height ${height}) is closed and faces outward`, () => {
    const mesh = pyramid(n, radius, height);
    assertEqual(mesh.vertices.length, n + 2, "Vertex count");
    assertEqual(mesh.triangles.length, 2 * n, "Triangle count");
    for (const [x, y, z] of mesh.vertices.slice(0, n)) {
      assertClose(Math.hypot(x, z), radius, "Perimeter radius");
      assertClose(y, -height / 2, "Perimeter height");
    }
    assertEqual(mesh.vertices[n], [0, -height / 2, 0], "Base center");
    assertEqual(mesh.vertices[n + 1], [0, height / 2, 0], "Apex");

    const edgeCounts = countEdgeUsage(mesh);
    assertEqual(edgeCounts.size, 3 * n, "Unique edge count");
    for (const [edge, count] of edgeCounts) {
      assertEqual(count, 2, `Triangles sharing edge ${edge}`);
    }
    assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
    assertEqual(validateMesh(mesh), [], "Validation issues");

    const normals = calculateFaceNormals(mesh);
    for (const [i, normal] of normals.entries()) {
      const [a, b, c] = getTriangleVertices(mesh, mesh.triangles[i]);
      const centroid = scale(add(add(a, b), c), 1 / 3);
      assertEqual(dot(normal, centroid) > tolerance, true, `Triangle ${i} faces outward`);
      if (i < n) {
        assertClose(normal[0], 0, "Base normal X");
        assertClose(normal[1], -1, "Base normal Y");
        assertClose(normal[2], 0, "Base normal Z");
      }
    }

    const baseArea = n * radius ** 2 * Math.sin(2 * Math.PI / n) / 2;
    const sideLength = 2 * radius * Math.sin(Math.PI / n);
    const slantHeight = Math.hypot(height, radius * Math.cos(Math.PI / n));
    const expectedArea = baseArea + n * sideLength * slantHeight / 2;
    assertClose(meshSurfaceArea(mesh), expectedArea, "Surface area");
  });
}

test("pyramid accepts existing options objects and applies defaults", () => {
  assertEqual(pyramid({}), pyramid(4, 1, 2), "Empty options");
  assertEqual(pyramid({ height: 3 }), pyramid(4, 1, 3), "Partial options");
  assertEqual(pyramid({ baseSides: 5, radius: 2.5, height: 3.5 }), pyramid(5, 2.5, 3.5),
    "All options");
});

test("pyramid rejects invalid side counts, radii, and heights", () => {
  for (const invalid of [-1, 0, 2, 3.5, NaN, Infinity, -Infinity]) {
    assertRangeError(() => pyramid(invalid, 1, 2), `Invalid baseSides ${invalid}`);
  }
  for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
    assertRangeError(() => pyramid(4, invalid, 2), `Invalid radius ${invalid}`);
    assertRangeError(() => pyramid(4, 1, invalid), `Invalid height ${invalid}`);
  }
});
