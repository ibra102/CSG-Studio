import {
  cone, cube, cuboid, cylinder, eulerCharacteristic, getBoundingBox, getBoundaryEdges,
  getConnectedComponents, getEdgeIncidence, getInconsistentWindingEdges, getNonManifoldEdges,
  getNonManifoldVertices, getTriangleAdjacency, getVertexAdjacency, getVertexTriangleIncidence,
  hasClosedEdgeConnectivity, hasConsistentWinding, meshSignedVolume, meshSurfaceArea,
  pyramid, reverseTriangleWinding, sphere, validateMesh,
} from "../geometry.ts";
import type { MeshValidationIssue, TriangleMesh, Vector3D } from "../geometry.ts";

// Absolute-relative tolerance for well-scaled analytical measurement fixtures.
const measurementTolerance = 1e-10;

function test(name: string, run: () => void): void {
  run();
  console.log(`PASS ${name}`);
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}. Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
  }
}

function assertClose(actual: number, expected: number, message: string): void {
  if (!(Math.abs(actual - expected) <= measurementTolerance * Math.max(1, Math.abs(expected)))) {
    throw new Error(`${message}. Expected approximately ${expected}, got ${actual}.`);
  }
}

function sorted(indices: number[]): number[] {
  return [...indices].sort((a, b) => a - b);
}

function translate(mesh: TriangleMesh, [x, y, z]: Vector3D): TriangleMesh {
  return {
    vertices: mesh.vertices.map(([a, b, c]) => [a + x, b + y, c + z]),
    triangles: mesh.triangles,
  };
}

function join(a: TriangleMesh, b: TriangleMesh): TriangleMesh {
  const offset = a.vertices.length;
  return {
    vertices: [...a.vertices, ...b.vertices],
    triangles: [...a.triangles, ...b.triangles.map(([i, j, k]): [number, number, number] =>
      [i + offset, j + offset, k + offset]
    )],
  };
}

function square(): TriangleMesh {
  return { vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], triangles: [[0, 1, 2], [0, 2, 3]] };
}

function issuesOf(mesh: TriangleMesh, code: MeshValidationIssue["code"]): MeshValidationIssue[] {
  return validateMesh(mesh).filter(issue => issue.code === code);
}

test("two triangles share directed incidence, triangle adjacency and vertex incidence", () => {
  const mesh = square();
  mesh.vertices.push([0, 0, 5]);
  const edges = getEdgeIncidence(mesh);
  assertEqual(edges.size, 5, "Unique edges");
  assertEqual(edges.get("0-2"), {
    edge: [0, 2], incidents: [{ triangleIndex: 0, direction: -1 }, { triangleIndex: 1, direction: 1 }],
  }, "Canonical shared edge and directed uses");
  assertEqual(getTriangleAdjacency(mesh, edges), [[1], [0]], "Triangle adjacency");
  assertEqual(getVertexAdjacency(mesh, edges).map(sorted), [[1, 2, 3], [0, 2], [0, 1, 3], [0, 2], []],
    "Vertex adjacency including an unused vertex");
  assertEqual(getVertexTriangleIncidence(mesh), [[0, 1], [0], [0, 1], [1], []], "Vertex incidence");
  assertEqual(getBoundaryEdges(mesh, edges).map(({ edge }) => edge.join("-")).sort(),
    ["0-1", "0-3", "1-2", "2-3"], "Open boundary edges");
  assertEqual(getNonManifoldVertices(mesh), [], "The open boundary has valid links");
  assertEqual(hasConsistentWinding(mesh), true, "Opposing directions on the shared edge");
});

test("each primitive is one edge-connected closed manifold with positive signed volume", () => {
  for (const mesh of [cube(), cuboid(), cylinder(), sphere(), pyramid(), cone()]) {
    const components = getConnectedComponents(mesh);
    assertEqual(components.length, 1, "Component count");
    assertEqual(sorted(components[0]), Array.from(mesh.triangles.keys()), "Component coverage");
    assertEqual(getBoundaryEdges(mesh), [], "Boundary edges");
    assertEqual(getNonManifoldEdges(mesh), [], "Non-manifold edges");
    assertEqual(getNonManifoldVertices(mesh), [], "Non-manifold vertices");
    assertEqual(hasConsistentWinding(mesh), true, "Local winding");
    assertEqual(meshSignedVolume(mesh) > 0, true, "Positive volume");
  }
  const mesh = cube();
  const edges = getEdgeIncidence(mesh);
  assertEqual([mesh.vertices.length, mesh.triangles.length, edges.size, eulerCharacteristic(mesh)],
    [8, 12, 18, 2], "Cube topology");
  assertEqual([...edges.values()].every(edge => edge.incidents.length === 2), true, "Two uses per edge");
  assertEqual(getTriangleAdjacency(mesh, edges).every(row => row.length === 3), true,
    "Three neighboring triangles per cube triangle");
});

test("malformed indices and repeated corners report original triangle indices", () => {
  const mesh = square();
  mesh.triangles = [[0, NaN, 1], [1, 1, 2], [0, 2, 3], [3, -1, 0], [0, 1.5, 3], [0, 1, 4]];
  mesh.triangles.length += 1;
  assertEqual(issuesOf(mesh, "INVALID_VERTEX_INDEX").map(issue => issue.triangleIndex),
    [0, 3, 4, 5, 6], "Invalid triangle indices");
  assertEqual(issuesOf(mesh, "REPEATED_VERTEX_INDEX").map(issue => issue.triangleIndex), [1],
    "Repeated vertex diagnostic");
  assertEqual(issuesOf(mesh, "BOUNDARY_EDGE").map(issue => issue.relatedTriangleIndices), [[2], [2], [2]],
    "Topology reports keep the original triangle numbering");
});

test("geometric degeneracy and duplicate index sets are classified independently", () => {
  const flat: TriangleMesh = { vertices: [[0, 0, 0], [1, 1, 0], [2, 2, 0]], triangles: [[0, 1, 2]] };
  assertEqual(issuesOf(flat, "DEGENERATE_TRIANGLE")[0].triangleIndex, 0, "Collinear face index");
  flat.vertices[2][1] += 2 * Number.EPSILON;
  assertEqual(issuesOf(flat, "DEGENERATE_TRIANGLE").length, 1, "Unresolved cross product from cancellation");
  flat.vertices[2] = [0, 1e-100, 0];
  assertEqual(issuesOf(flat, "DEGENERATE_TRIANGLE"), [], "Thin triangle with a resolved cross product");

  const mesh = square();
  mesh.triangles.push([2, 0, 1], [2, 1, 0]);
  const duplicates = issuesOf(mesh, "DUPLICATE_TRIANGLE");
  assertEqual(duplicates.map(issue => [issue.triangleIndex, issue.relatedTriangleIndices]),
    [[2, [0]], [3, [0]]], "Cyclic and reversed duplicates");
  const doubleFace = { vertices: mesh.vertices, triangles: [mesh.triangles[0], mesh.triangles[3]] };
  assertEqual(getNonManifoldVertices(doubleFace), [0, 1, 2], "Parallel link edges are not a simple cycle");
});

test("removing a cube face exposes its perimeter without pinching any vertex", () => {
  const mesh = cube();
  mesh.triangles = mesh.triangles.filter(triangle => !triangle.every(i => mesh.vertices[i][2] === 1));
  assertEqual(getBoundaryEdges(mesh).map(({ edge }) => edge.join("-")).sort(),
    ["4-5", "4-7", "5-6", "6-7"], "Hole perimeter");
  assertEqual(issuesOf(mesh, "BOUNDARY_EDGE").length, 4, "Boundary diagnostics");
  assertEqual(getNonManifoldVertices(mesh), [], "Boundary paths stay manifold");
});

test("three triangles on one edge create a non-manifold edge and branching links", () => {
  const mesh: TriangleMesh = {
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]],
    triangles: [[0, 1, 2], [1, 0, 3], [0, 1, 4]],
  };
  const overfull = getNonManifoldEdges(mesh);
  assertEqual(overfull.map(({ edge }) => edge), [[0, 1]], "Overfull edge");
  assertEqual(issuesOf(mesh, "NON_MANIFOLD_EDGE")[0].relatedTriangleIndices, [0, 1, 2], "Incident faces");
  assertEqual(getNonManifoldVertices(mesh), [0, 1], "Branched vertex links");
  assertEqual(getTriangleAdjacency(mesh).map(sorted), [[1, 2], [0, 2], [0, 1]], "All pairwise neighbors");
  assertEqual(getConnectedComponents(mesh).map(sorted), [[0, 1, 2]], "Overfull edge joins one component");
});

test("detects disconnected links where closed shells or open fans share only a vertex", () => {
  const mesh: TriangleMesh = {
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]],
    triangles: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3], [0, 4, 5], [0, 6, 4], [0, 5, 6], [4, 6, 5]],
  };
  assertEqual(hasClosedEdgeConnectivity(mesh), true, "Edge counts alone see a closed mesh");
  assertEqual(getNonManifoldVertices(mesh), [0], "Two disjoint closed links");
  const [issue] = issuesOf(mesh, "NON_MANIFOLD_VERTEX");
  assertEqual(issue.vertexIndex, 0, "Pinched vertex diagnostic");
  assertEqual(issue.relatedTriangleIndices, [0, 1, 2, 4, 5, 6], "Faces at pinched vertex");
  assertEqual(getConnectedComponents(mesh).map(sorted), [[0, 1, 2, 3], [4, 5, 6, 7]], "Separate shells");
  const openMesh = { vertices: mesh.vertices, triangles: [mesh.triangles[0], mesh.triangles[4]] };
  assertEqual(getNonManifoldVertices(openMesh), [0], "Open bow-tie vertex");
});

test("a reversed cube triangle produces three winding conflicts", () => {
  const mesh = cube();
  mesh.triangles[0] = reverseTriangleWinding(mesh.triangles[0]);
  assertEqual(hasConsistentWinding(mesh), false, "Winding conflict");
  assertEqual(getInconsistentWindingEdges(mesh).map(({ edge }) => edge.join("-")).sort(),
    ["0-2", "0-3", "2-3"], "Conflicting triangle edges");
  const issues = issuesOf(mesh, "INCONSISTENT_WINDING");
  assertEqual(issues.length, 3, "Winding diagnostics");
  assertEqual(issues.every(issue => issue.relatedTriangleIndices?.includes(0)), true, "Reversed face reported");
  assertEqual(getNonManifoldVertices(mesh), [], "Winding does not affect manifold links");
});

test("disconnected closed meshes validate and use local volume references", () => {
  const mesh = join(cube(2), translate(cube(4), [1e12, -1e12, 1e12]));
  assertEqual(validateMesh(mesh), [], "Separated closed components validate");
  assertEqual(getConnectedComponents(mesh).map(component => component.length), [12, 12], "Two shells");
  assertClose(meshSignedVolume(mesh), 72, "Sum of separated solid volumes");
});

test("box measurements match analytical values and translation preserves volume", () => {
  const box = cube(2);
  assertClose(meshSurfaceArea(box), 24, "Cube area");
  assertClose(meshSignedVolume(box), 8, "Cube volume");
  assertEqual(getBoundingBox(box), { min: [-1, -1, -1], max: [1, 1, 1] }, "Cube bounds");
  assertClose(meshSurfaceArea(cuboid(2, 3, 4)), 52, "Cuboid area");
  assertClose(meshSignedVolume(cuboid(2, 3, 4)), 24, "Cuboid volume");

  const shifted = translate(box, [1e12, -17, 6]);
  assertClose(meshSignedVolume(shifted), 8, "Translated cube volume");
  assertEqual(getBoundingBox(shifted), { min: [1e12 - 1, -18, 5], max: [1e12 + 1, -16, 7] },
    "Translated cube bounds");
  shifted.triangles = shifted.triangles.map(reverseTriangleWinding);
  assertEqual(hasConsistentWinding(shifted), true, "Reversing every face preserves local winding");
  assertClose(meshSignedVolume(shifted), -8, "Reversed cube volume");
});

test("a negatively oriented cavity shell subtracts from signed volume", () => {
  const cavity = cube(2);
  cavity.triangles = cavity.triangles.map(reverseTriangleWinding);
  const mesh = join(cube(4), cavity);
  assertEqual(validateMesh(mesh), [], "Cavity topology validates");
  assertClose(meshSignedVolume(mesh), 56, "Outer minus inner cube volume");
});

test("curved primitive volumes approach analytic results from below", () => {
  const baseOctagonArea = 8 * Math.sqrt(2);
  assertClose(meshSignedVolume(cylinder(2, 3, 8)), baseOctagonArea * 3, "Octagonal cylinder volume");
  assertClose(meshSignedVolume(cone(2, 3, 8)), baseOctagonArea, "Octagonal cone volume");
  for (const [build, expected] of [
    [(n: number) => cylinder(2, 3, n), 12 * Math.PI],
    [(n: number) => cone(2, 3, n), 4 * Math.PI],
    [(n: number) => sphere(2, n, n / 2), 32 * Math.PI / 3],
  ] as const) {
    const coarse = meshSignedVolume(build(8));
    const fine = meshSignedVolume(build(256));
    assertEqual(coarse > 0 && coarse < fine && fine < expected, true, "Inscribed tessellation converges");
    assertEqual((expected - fine) / expected < 0.001, true, "Fine relative volume error below 0.1%");
  }
});

test("canonical empty mesh has no bounds or topology and has zero measurements", () => {
  const mesh: TriangleMesh = { vertices: [], triangles: [] };
  assertEqual(validateMesh(mesh), [], "Empty validation");
  assertEqual(getBoundingBox(mesh), null, "Empty bounds");
  assertEqual([meshSurfaceArea(mesh), meshSignedVolume(mesh), eulerCharacteristic(mesh)], [0, 0, 0],
    "Empty measurements");
  assertEqual(getConnectedComponents(mesh), [], "Empty components");
  assertEqual(getEdgeIncidence(mesh).size, 0, "Empty edges");
  assertEqual(hasClosedEdgeConnectivity(mesh), false, "Closed-edge predicate requires triangles");
  assertEqual(hasConsistentWinding(mesh), true, "No conflicting edges");
});

test("topology, measurements, and validation work on a frozen input", () => {
  const mesh = cube();
  mesh.vertices.push([9, 8, 7]);
  const before = JSON.stringify(mesh);
  for (const vertex of mesh.vertices) Object.freeze(vertex);
  for (const triangle of mesh.triangles) Object.freeze(triangle);
  Object.freeze(mesh.vertices);
  Object.freeze(mesh.triangles);
  Object.freeze(mesh);

  getEdgeIncidence(mesh).values().next().value!.edge[0] = 99;
  getTriangleAdjacency(mesh);
  getVertexAdjacency(mesh);
  getVertexTriangleIncidence(mesh);
  getNonManifoldVertices(mesh);
  getConnectedComponents(mesh);
  hasConsistentWinding(mesh);
  meshSignedVolume(mesh);
  meshSurfaceArea(mesh);
  validateMesh(mesh);
  const bounds = getBoundingBox(mesh)!;
  assertEqual(bounds.max, [9, 8, 7], "Bounds include unused vertices");
  bounds.max[0] = 99;
  assertEqual(JSON.stringify(mesh), before, "Input geometry and indices are preserved");
});
