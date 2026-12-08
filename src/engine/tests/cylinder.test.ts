import {
  add,
  calculateFaceNormals,
  countEdgeUsage,
  cylinder,
  dot,
  eulerCharacteristic,
  generateCylinderBottomTriangles,
  generateCylinderSideTriangles,
  generateCylinderTopTriangles,
  generateCylinderVertices,
  getTriangleVertices,
  hasClosedEdgeConnectivity,
  scale,
  triangleArea,
  validateCylinderDimensions,
  validateMesh,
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

function assertClose(actual: number, expected: number, message: string): void {
  if (!(Math.abs(actual - expected) <= 1e-10)) {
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

test("a three-segment cylinder orders the rings, centers, side triangles and cap fans", () => {
  const vertices = generateCylinderVertices(2, 6, 3);
  const z = Math.sqrt(3);
  const expectedVertices = [
    [2, -3, 0], [-1, -3, z], [-1, -3, -z],
    [2, 3, 0], [-1, 3, z], [-1, 3, -z],
    [0, -3, 0], [0, 3, 0],
  ];
  assertEqual(vertices.length, expectedVertices.length, "Vertex count");
  for (const [i, point] of vertices.entries()) {
    for (const [axis, coordinate] of point.entries()) {
      assertClose(coordinate, expectedVertices[i][axis], `Vertex ${i}, axis ${axis}`);
    }
  }

  const sides = [[0, 3, 4], [0, 4, 1], [1, 4, 5], [1, 5, 2], [2, 5, 3], [2, 3, 0]];
  const bottom = [[6, 0, 1], [6, 1, 2], [6, 2, 0]];
  const top = [[7, 4, 3], [7, 5, 4], [7, 3, 5]];
  assertEqual(generateCylinderSideTriangles(3), sides, "Side triangles");
  assertEqual(generateCylinderBottomTriangles(3), bottom, "Bottom cap triangles");
  assertEqual(generateCylinderTopTriangles(3), top, "Top cap triangles");
  assertEqual(cylinder(2, 6, 3), { vertices, triangles: [...sides, ...bottom, ...top] }, "Mesh");
});

test("the default cylinder uses radius 1, height 2 and 16 segments", () => {
  const mesh = cylinder();
  assertEqual(mesh, cylinder(1, 2, 16), "Default cylinder");
  for (const [i, [x, y, z]] of mesh.vertices.slice(0, 32).entries()) {
    assertClose(Math.hypot(x, z), 1, `Radius at ring vertex ${i}`);
    assertEqual(y, i < 16 ? -1 : 1, `Height at ring vertex ${i}`);
  }
  assertEqual(mesh.vertices.slice(32), [[0, -1, 0], [0, 1, 0]], "Cap centers");
});

for (const [radius, height, segments] of [[1, 2, 16], [2, 6, 3]]) {
  test(`${segments}-segment cylinder is closed and every triangle faces outward`, () => {
    const mesh = cylinder(radius, height, segments);
    const edgeCounts = countEdgeUsage(mesh);
    assertEqual(mesh.vertices.length, 2 * segments + 2, "Vertex count");
    assertEqual(mesh.triangles.length, 4 * segments, "Triangle count");
    assertEqual(edgeCounts.size, 6 * segments, "Unique edge count");
    for (const [edge, count] of edgeCounts) {
      assertEqual(count, 2, `Triangles sharing edge ${edge}`);
    }
    assertEqual(hasClosedEdgeConnectivity(mesh), true, "Closed edge connectivity");
    assertEqual(eulerCharacteristic(mesh), 2, "Euler characteristic");
    assertEqual(validateMesh(mesh), [], "Validation issues");

    for (const [i, normal] of calculateFaceNormals(mesh).entries()) {
      assertEqual(triangleArea(mesh, i) > 0, true, `Triangle ${i} has positive area`);
      if (i < 2 * segments) {
        const [a, b, c] = getTriangleVertices(mesh, mesh.triangles[i]);
        const [x, , z] = scale(add(add(a, b), c), 1 / 3);
        assertEqual(dot(normal, [x, 0, z]) > 0, true, `Side triangle ${i} faces outward`);
        assertClose(normal[1], 0, `Side triangle ${i} normal Y`);
      } else {
        const expectedY = i < 3 * segments ? -1 : 1;
        assertClose(normal[0], 0, `Cap triangle ${i} normal X`);
        assertClose(normal[1], expectedY, `Cap triangle ${i} normal Y`);
        assertClose(normal[2], 0, `Cap triangle ${i} normal Z`);
      }
    }
  });
}

test("cylinder validation rejects invalid radii, heights and segment counts", () => {
  for (const generate of [validateCylinderDimensions, cylinder]) {
    for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
      assertRangeError(() => generate(invalid, 2, 16), `Invalid radius ${invalid}`);
      assertRangeError(() => generate(1, invalid, 16), `Invalid height ${invalid}`);
    }
    for (const invalid of [-1, 0, 2, 3.5, NaN, Infinity, -Infinity]) {
      assertRangeError(() => generate(1, 2, invalid), `Invalid radialSegments ${invalid}`);
    }
  }
});
