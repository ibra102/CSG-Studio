import {
  calculateFaceNormals, composeTransforms, cone, cube, cuboid, cylinder, dot, getBoundingBox,
  getConnectedComponents, getNonManifoldEdges, getNonManifoldVertices, hasClosedEdgeConnectivity,
  hasConsistentWinding, identityTransform, meshSignedVolume, meshSurfaceArea, pyramid,
  reverseTriangleWinding, rotateMesh, rotationX, rotationY, rotationZ, scaleMesh, scaleTransform,
  sphere, transformMesh, transformPoint, translateMesh, translationTransform, validateMesh,
  MAX_ABSOLUTE_COORDINATE, MAX_PRIMITIVE_DIMENSION, MIN_PRIMITIVE_DIMENSION,
} from "../geometry.ts";
import type { AffineTransform, Point3D, TriangleMesh } from "../geometry.ts";

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  check(JSON.stringify(actual) === JSON.stringify(expected),
    `${message}. Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
}

function close(actual: number, expected: number, message: string): void {
  check(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)),
    `${message}. Expected ${expected}, got ${actual}.`);
}

function pointClose(actual: Point3D, expected: Point3D): void {
  actual.forEach((coordinate, axis) => close(coordinate, expected[axis], `Axis ${axis}`));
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

test("identity and empty composition copy coordinates and preserve triangle order", () => {
  const box = cuboid(2, 4, 6);
  const point: Point3D = [2, -3, 4];
  for (const transform of [identityTransform(), composeTransforms()]) {
    const result = transformPoint(point, transform);
    equal(result, point, "Identity point");
    check(result !== point, "Identity point must be independent");
    equal(transformMesh(box, transform), box, "Identity mesh");
  }
});

test("translation moves all stored points and preserves area, volume, and index order", () => {
  const box = cuboid(2, 4, 6);
  box.vertices.push([4, 5, 6]);
  const offset: Point3D = [5, -3, 2];
  const transform = translationTransform(offset);
  offset[0] = 100;
  equal(transformPoint([1, 2, 3], transform), [6, -1, 5], "Translation owns its offset");

  const moved = translateMesh(box, [5, -3, 2]);
  equal(moved.vertices.at(-1), [9, 2, 8], "Unused vertex moved");
  equal(moved.triangles, box.triangles, "Triangle order");
  equal(getBoundingBox(moved), { min: [4, -5, -1], max: [9, 2, 8] }, "Translated AABB");
  close(meshSurfaceArea(moved), 88, "Translated area");
  close(meshSignedVolume(moved), 48, "Translated volume");
});

test("right-hand 90 and 180 degree rotations follow all three axes", () => {
  for (const [rotate, vector, quarter, half] of [
    [rotationX, [0, 1, 0], [0, 0, 1], [0, -1, 0]],
    [rotationY, [0, 0, 1], [1, 0, 0], [0, 0, -1]],
    [rotationZ, [1, 0, 0], [0, 1, 0], [-1, 0, 0]],
  ] as const) {
    pointClose(transformPoint(vector, rotate(Math.PI / 2)), [...quarter]);
    pointClose(transformPoint(vector, rotate(Math.PI)), [...half]);
  }

  const box = cuboid(2, 4, 6);
  const rotated = rotateMesh(box, "z", Math.PI / 2);
  const bounds = getBoundingBox(rotated)!;
  pointClose(bounds.min, [-2, -1, -3]);
  pointClose(bounds.max, [2, 1, 3]);
  equal(rotated.triangles, box.triangles, "Rotated index order");
  close(meshSurfaceArea(rotated), 88, "Rotated area");
  close(meshSignedVolume(rotated), 48, "Rotated volume");
  close(meshSignedVolume(rotateMesh(box, "x", Math.PI)), 48, "Half-turn about X");
  close(meshSignedVolume(rotateMesh(box, "y", Math.PI)), 48, "Half-turn about Y");
});

test("rotation and scaling keep the supplied pivot fixed", () => {
  const pivot: Point3D = [2, 1, -1];
  const rotation = rotationZ(Math.PI / 2, pivot);
  const scaling = scaleTransform([-2, 3, 0.5], pivot);
  pointClose(transformPoint(pivot, rotation), pivot);
  pointClose(transformPoint([3, 1, -1], rotation), [2, 2, -1]);
  equal(transformPoint(pivot, scaling), pivot, "Fixed scale pivot");
  equal(transformPoint([3, 3, 2], scaling), [0, 7, 0.5], "Scale around pivot");
  equal(getBoundingBox(scaleMesh(cube(), 2, [1, 0, 0])),
    { min: [-3, -2, -2], max: [1, 2, 2] }, "Mesh scaling around pivot");
  pointClose(getBoundingBox(rotateMesh(cube(), "z", Math.PI, [1, 0, 0]))!.min, [1, -1, -1]);
});

test("composition applies transforms in argument order", () => {
  const point: Point3D = [1, 0, 0];
  const translation = translationTransform([2, 0, 0]);
  const rotation = rotationZ(Math.PI / 2);
  pointClose(transformPoint(point, composeTransforms(translation, rotation, scaleTransform(2))), [0, 6, 0]);
  pointClose(transformPoint(point, composeTransforms(rotation, translation)), [2, 1, 0]);
});

test("scale changes area quadratically and volume cubically or by the axis product", () => {
  const box = cube();
  for (const factor of [3, -3]) {
    const scaled = scaleMesh(box, factor);
    close(meshSurfaceArea(scaled), 24 * factor ** 2, "Uniform area");
    close(meshSignedVolume(scaled), 8 * Math.abs(factor) ** 3, "Uniform volume");
  }
  const stretched = scaleMesh(box, [2, 3, 4]);
  close(meshSurfaceArea(stretched), 208, "Area of the 4 × 6 × 8 cuboid");
  close(meshSignedVolume(stretched), 192, "Volume of the 4 × 6 × 8 cuboid");
  equal(getBoundingBox(stretched), { min: [-2, -3, -4], max: [2, 3, 4] }, "Stretched AABB");
});

test("a custom affine matrix scales signed volume by the magnitude of its determinant", () => {
  const matrix: AffineTransform = {
    linear: [[2, 1, 0], [0, 3, 0], [0, 0, -1]],
    translation: [4, -2, 3],
  };
  const box = cuboid(2, 4, 6);
  const transformed = transformMesh(box, matrix);
  equal(getBoundingBox(transformed), { min: [0, -8, 0], max: [8, 4, 6] }, "Sheared AABB");
  close(meshSignedVolume(transformed), 6 * 48, "Determinant-scaled volume");
  equal(transformed.triangles, box.triangles.map(reverseTriangleWinding), "Negative determinant winding");
  equal(validateMesh(transformed), [], "Sheared solid validation");

  const inward = { ...box, triangles: box.triangles.map(reverseTriangleWinding) };
  close(meshSignedVolume(transformMesh(inward, matrix)), -6 * 48, "Signed volume of an inward mesh");
});

test("single-axis reflection reverses winding once, preserving topology and outward normals", () => {
  for (const mesh of [cube(), cuboid(2, 4, 6), cylinder(), cone(), pyramid(), sphere()]) {
    const reflected = scaleMesh(mesh, [-1, 1, 1]);
    equal(reflected.triangles, mesh.triangles.map(reverseTriangleWinding), "Reflected winding");
    equal(reflected.vertices.length, mesh.vertices.length, "Vertex count");
    equal(getConnectedComponents(reflected).map(component => component.sort((a, b) => a - b)),
      getConnectedComponents(mesh).map(component => component.sort((a, b) => a - b)), "Face components");
    check(hasClosedEdgeConnectivity(reflected) && hasConsistentWinding(reflected), "Closed and consistently wound");
    equal(getNonManifoldEdges(reflected), [], "Manifold edges");
    equal(getNonManifoldVertices(reflected), [], "Manifold vertices");
    equal(validateMesh(reflected), [], "Reflected primitive validates");
    close(meshSignedVolume(reflected), meshSignedVolume(mesh), "Reflection preserves signed volume");
    calculateFaceNormals(reflected).forEach((normal, index) => {
      const vertex = reflected.vertices[reflected.triangles[index][0]];
      check(dot(normal, vertex) > 0, `Face ${index} must remain outward-facing`);
    });
  }
});

test("two reflections preserve winding whether combined or applied separately", () => {
  const box = cube();
  const composed = composeTransforms(scaleTransform([-1, 1, 1]), scaleTransform([1, -1, 1]));
  const combined = transformMesh(box, composed);
  equal(combined, scaleMesh(box, [-1, -1, 1]), "Two-axis scale");
  equal(combined, scaleMesh(scaleMesh(box, [-1, 1, 1]), [1, -1, 1]), "Sequential reflections");
  equal(combined.triangles, box.triangles, "Positive determinant winding");
  close(meshSignedVolume(combined), 8, "Positive volume");
});

test("conditioning rejects singular and near-singular maps independent of matrix magnitude", () => {
  rejects(() => scaleTransform([1, 0, 1]), /singular/);
  for (const magnitude of [1, 1e-100, 1e100]) {
    rejects(() => scaleTransform([magnitude, magnitude, magnitude * 1e-16]), /ill-conditioned/);
  }
  const illConditioned: AffineTransform = {
    linear: [[1, 1, 0], [1, 1 + Number.EPSILON, 0], [0, 0, 1]],
    translation: [0, 0, 0],
  };
  rejects(() => transformMesh(cube(), illConditioned), /ill-conditioned/);
  rejects(() => transformPoint([1, 0, 0], {
    linear: [[1, 5, 7], [3, 15, 21], [7, 35, 49]],
    translation: [0, 0, 0],
  }), /ill-conditioned/);
  rejects(() => composeTransforms(scaleTransform([1, 1, 1e-8]), scaleTransform([1, 1, 1e-8])),
    /ill-conditioned/);
  for (const magnitude of [1e-200, Number.MIN_VALUE, 1e100]) {
    equal(transformPoint([1, 0, 0], scaleTransform(magnitude)), [magnitude, 0, 0], "Small or large uniform scale");
  }
});

test("non-finite or malformed transform inputs fail explicitly", () => {
  rejects(() => translationTransform([0, NaN, 0]), /translation/i);
  rejects(() => scaleTransform(Infinity), /scale/i);
  rejects(() => rotationX(-Infinity), /angle/i);
  rejects(() => rotationY(0, [0, NaN, 0]), /coordinates/i);
  rejects(() => Reflect.apply(scaleTransform, undefined, [[1, 2]]), /scale/i);
  rejects(() => Reflect.apply(rotateMesh, undefined, [cube(), "w", 1]), /axis/i);
  for (const malformed of [null, {}, { linear: [[1, 0, 0], undefined, [0, 0, 1]], translation: [0, 0, 0] }]) {
    rejects(() => Reflect.apply(transformPoint, undefined, [[1, 2, 3], malformed]), /affine/i);
  }
  rejects(() => transformPoint([0, 0, 0], {
    linear: [[Infinity, 0, 0], [0, 1, 0], [0, 0, 1]],
    translation: [0, 0, 0],
  }), /affine/i);
});

test("frozen input works and result arrays and tuples are independently writable", () => {
  const box = cube();
  const frozen = Object.freeze({
    vertices: Object.freeze(box.vertices.map(vertex => Object.freeze(vertex))),
    triangles: Object.freeze(box.triangles.map(triangle => Object.freeze(triangle))),
  });
  const original = JSON.stringify(frozen);
  for (const transform of [identityTransform(), translationTransform([1, 2, 3]), scaleTransform([-1, 1, 1])]) {
    const copy = transformMesh(frozen, transform);
    check(copy.vertices !== frozen.vertices && copy.triangles !== frozen.triangles, "Own mesh arrays");
    check(copy.vertices.every((vertex, i) => vertex !== frozen.vertices[i]), "Own vertex tuples");
    check(copy.triangles.every((triangle, i) => triangle !== frozen.triangles[i]), "Own index tuples");
    copy.vertices[0][0] = 100;
    copy.triangles[0][0] = 100;
    check(JSON.stringify(frozen) === original, "Frozen input unchanged");
  }
});

test("empty meshes return fresh empty arrays and invalid transforms still fail", () => {
  const empty = { vertices: [], triangles: [] };
  const result = scaleMesh(empty, [-1, 1, 1]);
  equal(result, empty, "Canonical empty result");
  check(result.vertices !== empty.vertices && result.triangles !== empty.triangles, "Empty arrays are independent");
  equal(validateMesh(result), [], "Empty mesh validates");
  rejects(() => scaleMesh(empty, 0), /singular/);
});

test("coordinate overflow and underflowed matrix products are rejected", () => {
  rejects(() => transformPoint([MAX_ABSOLUTE_COORDINATE, 0, 0], scaleTransform(2)), /coordinates/i);
  rejects(() => translateMesh(cube(), [2 * MAX_ABSOLUTE_COORDINATE, 0, 0]), /coordinates/i);
  rejects(() => transformPoint([2, 0, 0], scaleTransform(Number.MAX_VALUE)), /finite/i);
  rejects(() => composeTransforms(scaleTransform(1e-200), scaleTransform(1e-200)), /singular/);
});

test("translation rejects distinct coordinates that round to the same position", () => {
  rejects(() => translateMesh(cube(), [1e16, 0, 0]), /collapses distinct vertices/);
  const unused = { vertices: [[0, 0, 0], [1, 0, 0]] as Point3D[], triangles: [] };
  rejects(() => translateMesh(unused, [1e16, 0, 0]), /collapses distinct vertices/);
  const coincident = { vertices: [[0, 0, 0], [0, 0, 0]] as Point3D[], triangles: [] };
  equal(translateMesh(coincident, [1e16, 0, 0]).vertices,
    [[1e16, 0, 0], [1e16, 0, 0]], "Existing coincidence keeps both indices");
});

test("rounding can flatten or reverse a face even when its vertices remain distinct", () => {
  const flattened: TriangleMesh = { vertices: [[0, 0, 0], [2, 0.4, 0], [4, 0.9, 0]], triangles: [[0, 1, 2]] };
  rejects(() => translateMesh(flattened, [1e16, 1e16, 0]), /degenerate/);
  const reversed: TriangleMesh = {
    vertices: [[0.99, -0.99, 0], [1.1, 0.9, 0], [0.9, -1.1, 0]],
    triangles: [[0, 1, 2]],
  };
  rejects(() => translateMesh(reversed, [1e16, 1e16, 0]), /orientation/);
});

test("transform rejects malformed meshes and keeps existing open topology", () => {
  const mesh: TriangleMesh = { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], triangles: [[0, 1, 2]] };
  const issues = validateMesh(translateMesh(mesh, [1, 2, 3])).map(issue => issue.code);
  equal(issues, ["BOUNDARY_EDGE", "BOUNDARY_EDGE", "BOUNDARY_EDGE"], "Open mesh stays open");
  rejects(() => Reflect.apply(transformMesh, undefined, [{ vertices: [] }, identityTransform()]), /arrays/);
  rejects(() => scaleMesh({ ...mesh, triangles: [[0, 1, 3]] }, 1), /invalid vertex index/);
  rejects(() => scaleMesh({ ...mesh, triangles: [[0, 1, 1]] }, 1), /repeats/);
  rejects(() => scaleMesh({ ...mesh, vertices: [[0, 0, 0], [1, 1, 0], [2, 2, 0]] }, 1), /unresolved/);
  const sparse = cube();
  sparse.vertices.length += 1;
  rejects(() => scaleMesh(sparse, 1), /coordinates/);
});

test("identity preserves minimum and maximum primitive cases without requiring positive volume", () => {
  for (const dimension of [MIN_PRIMITIVE_DIMENSION, MAX_PRIMITIVE_DIMENSION]) {
    const box = cube(dimension);
    const copied = transformMesh(box, identityTransform());
    equal(copied, box, "Extreme-sized meshes survive identity");
    equal(validateMesh(copied), [], "Extreme-sized mesh validates");
  }
  equal(meshSignedVolume(scaleMesh(cube(MIN_PRIMITIVE_DIMENSION), 2)), 0, "Tiny cube volume underflows");
  close(meshSignedVolume(scaleMesh(cube(MAX_PRIMITIVE_DIMENSION), 0.5)) / 1e300, 0.125, "Large scaled volume");
});
