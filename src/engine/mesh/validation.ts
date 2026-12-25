import { hasFiniteCoordinates, hasSupportedCoordinates } from "../math/tolerance.ts";
import { hasValidVertexIndices, isDegenerateTriangle } from "./normals.ts";
import { getEdgeIncidence, getNonManifoldVertices, getVertexTriangleIncidence } from "./topology.ts";
import type { EdgeIncidence } from "./topology.ts";
import { hasMeshArrays } from "./types.ts";
import type { MeshValidationIssue, TriangleMesh } from "./types.ts";

function validateEdge({ edge, incidents }: EdgeIncidence): MeshValidationIssue | undefined {
  const relatedTriangleIndices = incidents.map(({ triangleIndex }) => triangleIndex);
  if (incidents.length === 1) {
    return {
      code: "BOUNDARY_EDGE",
      message: `Edge ${edge.join("-")} is used by one triangle.`,
      edge,
      relatedTriangleIndices,
    };
  }
  if (incidents.length > 2) {
    return {
      code: "NON_MANIFOLD_EDGE",
      message: `Edge ${edge.join("-")} is used by ${incidents.length} triangles.`,
      edge,
      relatedTriangleIndices,
    };
  }
  if (incidents[0].direction === incidents[1].direction) {
    return {
      code: "INCONSISTENT_WINDING",
      message: `Both triangles traverse edge ${edge.join("-")} in the same direction.`,
      edge,
      relatedTriangleIndices,
    };
  }
}

export function validateMesh(mesh: unknown): MeshValidationIssue[] {
  if (!hasMeshArrays(mesh)) {
    return [{ code: "INVALID_MESH_CONTAINER", message: "Mesh must contain vertex and triangle arrays." }];
  }

  const issues: MeshValidationIssue[] = [];
  const topologyMesh: TriangleMesh = { vertices: new Array(mesh.vertices.length), triangles: [] };
  for (const [vertexIndex, point] of mesh.vertices.entries()) {
    if (!hasFiniteCoordinates(point)) {
      issues.push({
        code: "NON_FINITE_VERTEX_COORDINATE",
        message: `Vertex ${vertexIndex} must have exactly three finite coordinates.`,
        vertexIndex,
      });
      continue;
    }
    topologyMesh.vertices[vertexIndex] = point;
    if (!hasSupportedCoordinates(point)) {
      issues.push({
        code: "UNSUPPORTED_VERTEX_COORDINATE",
        message: `Vertex ${vertexIndex} exceeds the supported coordinate range.`,
        vertexIndex,
      });
    }
  }

  const topologyTriangles = new Set<number>();
  const firstTriangleByVertices = new Map<string, number>();
  for (const [triangleIndex, triangle] of mesh.triangles.entries()) {
    if (!hasValidVertexIndices(mesh, triangle)) {
      issues.push({
        code: "INVALID_VERTEX_INDEX",
        message: `Triangle ${triangleIndex} must reference three integer indices in the vertex array.`,
        triangleIndex,
      });
      continue;
    }

    const [a, b, c] = triangle;
    if (a === b || b === c || c === a) {
      issues.push({
        code: "REPEATED_VERTEX_INDEX",
        message: `Triangle ${triangleIndex} repeats a vertex index.`,
        triangleIndex,
      });
      continue;
    }

    topologyTriangles.add(triangleIndex);
    topologyMesh.triangles[triangleIndex] = triangle;
    const key = [a, b, c].sort((x, y) => x - y).join(",");
    const first = firstTriangleByVertices.get(key);
    if (first === undefined) {
      firstTriangleByVertices.set(key, triangleIndex);
    } else {
      issues.push({
        code: "DUPLICATE_TRIANGLE",
        message: `Triangle ${triangleIndex} repeats the face at triangle ${first}.`,
        triangleIndex,
        relatedTriangleIndices: [first],
      });
    }

    const firstPoint = topologyMesh.vertices[a];
    const secondPoint = topologyMesh.vertices[b];
    const thirdPoint = topologyMesh.vertices[c];
    if (!firstPoint || !secondPoint || !thirdPoint) continue;
    try {
      if (isDegenerateTriangle(firstPoint, secondPoint, thirdPoint)) {
        issues.push({
          code: "DEGENERATE_TRIANGLE",
          message: `Triangle ${triangleIndex} has zero or numerically unresolved area.`,
          triangleIndex,
        });
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      issues.push({
        code: "NON_FINITE_TRIANGLE_GEOMETRY",
        message: `Triangle ${triangleIndex} has non-finite geometry. ${error.message}`,
        triangleIndex,
      });
    }
  }

  const edges = getEdgeIncidence(topologyMesh, topologyTriangles);
  for (const incidence of edges.values()) {
    const issue = validateEdge(incidence);
    if (issue) issues.push(issue);
  }

  const vertexIncidence = getVertexTriangleIncidence(topologyMesh, topologyTriangles);
  for (const vertexIndex of getNonManifoldVertices(topologyMesh, vertexIncidence)) {
    issues.push({
      code: "NON_MANIFOLD_VERTEX",
      message: `Triangles around vertex ${vertexIndex} must form one cycle or one boundary path.`,
      vertexIndex,
      relatedTriangleIndices: vertexIncidence[vertexIndex],
    });
  }

  return issues;
}
