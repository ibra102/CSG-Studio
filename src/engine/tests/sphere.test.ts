import {
  add,
  calculateFaceNormals,
  countEdgeUsage,
  dot,
  eulerCharacteristic,
  generateSphereTriangles,
  generateSphereVertices,
  getTriangleVertices,
  hasClosedEdgeConnectivity,
  length,
  meshSurfaceArea,
  scale,
  sphere,
  triangleArea,
  validateMesh,
  validateSphereDimensions,
} from "../geometry.ts";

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

function assertRangeError(action: () => void, parameter: string): void {
  try {
    action();
  } catch (error) {
    if (error instanceof RangeError && error.message.includes(parameter)) return;
    throw error;
  }
  throw new Error(`Expected a RangeError describing ${parameter}.`);
}

test("sphere accepts positional arguments and existing options objects", () => {
  assertEqual(sphere(), sphere(1, 16, 8), "Default sphere");
  assertEqual(sphere({}), sphere(), "Empty options");
  assertEqual(sphere({ heightSegments: 3 }), sphere(1, 16, 3), "Partial options");
  assertEqual(sphere({ radius: 2, widthSegments: 5, heightSegments: 3 }), {
    vertices: generateSphereVertices(2, 5, 3),
    triangles: generateSphereTriangles(5, 3),
  }, "Custom options");
});

test("sphere triangles share pole indices and wrap both rings at the seam", () => {
  assertEqual(generateSphereTriangles(3, 3), [
    [0, 2, 1], [0, 3, 2], [0, 1, 3],
    [1, 2, 5], [1, 5, 4], [2, 3, 6], [2, 6, 5], [3, 1, 4], [3, 4, 6],
    [7, 4, 5], [7, 5, 6], [7, 6, 4],
  ], "Ordered north fan, latitude band, and south fan");
});

for (const [radius, width, height] of [[2, 3, 2], [1, 16, 8], [2.5, 32, 16]]) {
  test(`${width}×${height} sphere has unique vertices and a closed outward-facing surface`, () => {
    const mesh = sphere(radius, width, height);
    const ringVertices = width * (height - 1);
    const tolerance = radius * 1e-10;
    assertEqual(mesh.vertices.length, ringVertices + 2, "Vertex count");
    assertEqual(mesh.triangles.length, 2 * ringVertices, "Triangle count");
    assertEqual(mesh.vertices[0], [0, radius, 0], "North pole");
    assertEqual(mesh.vertices[ringVertices + 1], [0, -radius, 0], "South pole");

    const uniquePoints = new Set(mesh.vertices.map(point => JSON.stringify(point)));
    assertEqual(uniquePoints.size, mesh.vertices.length, "Distinct pole and ring positions");
    for (const point of mesh.vertices) {
      assertEqual(Math.abs(length(point) - radius) <= tolerance, true, "Vertex on sphere");
    }

    const edges = countEdgeUsage(mesh);
    assertEqual(edges.size, 3 * ringVertices, "Unique edges");
    for (const [edge, count] of edges) {
      assertEqual(count, 2, `Triangles sharing edge ${edge}`);
    }
    assertEqual(hasClosedEdgeConnectivity(mesh), true, "Closed mesh");
    assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
    assertEqual(validateMesh(mesh), [], "Validation issues");
    assertEqual(meshSurfaceArea(mesh) > 0, true, "Positive surface area");

    for (const [i, normal] of calculateFaceNormals(mesh).entries()) {
      const [a, b, c] = getTriangleVertices(mesh, mesh.triangles[i]);
      const centroid = scale(add(add(a, b), c), 1 / 3);
      assertEqual(triangleArea(mesh, i) > 0, true, `Triangle ${i} has positive area`);
      assertEqual(dot(normal, centroid) > tolerance, true, `Triangle ${i} faces outward`);
    }
  });
}

test("sphere rejects invalid radii and segment counts", () => {
  for (const generate of [validateSphereDimensions, sphere]) {
    for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
      assertRangeError(() => generate(invalid, 16, 8), "radius");
    }
    for (const invalid of [-1, 0, 2, 3.5, NaN, Infinity, -Infinity]) {
      assertRangeError(() => generate(1, invalid, 8), "widthSegments");
    }
    for (const invalid of [-1, 0, 1, 2.5, NaN, Infinity, -Infinity]) {
      assertRangeError(() => generate(1, 16, invalid), "heightSegments");
    }
  }
  assertRangeError(() => sphere({ widthSegments: 0 }), "widthSegments");
});
