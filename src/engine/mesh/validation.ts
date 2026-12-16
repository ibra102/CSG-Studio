import { hasFiniteCoordinates, hasSupportedCoordinates } from "../math/tolerance.ts";
import { cross, length, subtract } from "../math/vector3.ts";
import { hasValidVertexIndices, isDegenerateCrossProduct } from "./normals.ts";
import { getEdgeIncidence, getNonManifoldVertices, getVertexTriangleIncidence } from "./topology.ts";
import type { EdgeIncidence } from "./topology.ts";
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

export function validateMesh(mesh: TriangleMesh): MeshValidationIssue[] {
  const issues: MeshValidationIssue[] = [];
  const nonFiniteVertices = new Set<number>();
  for (const [vertexIndex, point] of mesh.vertices.entries()) {
    if (!hasFiniteCoordinates(point)) {
      nonFiniteVertices.add(vertexIndex);
      issues.push({
        code: "NON_FINITE_VERTEX_COORDINATE",
        message: `Vertex ${vertexIndex} must have exactly three finite coordinates.`,
        vertexIndex,
      });
    } else if (!hasSupportedCoordinates(point)) {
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

    if (triangle.some(index => nonFiniteVertices.has(index))) continue;
    try {
      const ab = subtract(mesh.vertices[b], mesh.vertices[a]);
      const ac = subtract(mesh.vertices[c], mesh.vertices[a]);
      const perpendicular = cross(ab, ac);
      const area = length(perpendicular) / 2;
      if (area === 0 || isDegenerateCrossProduct(ab, ac, perpendicular)) {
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

  const edges = getEdgeIncidence(mesh, topologyTriangles);
  for (const incidence of edges.values()) {
    const issue = validateEdge(incidence);
    if (issue) issues.push(issue);
  }

  const vertexIncidence = getVertexTriangleIncidence(mesh, topologyTriangles);
  for (const vertexIndex of getNonManifoldVertices(mesh, vertexIncidence)) {
    issues.push({
      code: "NON_MANIFOLD_VERTEX",
      message: `Triangles around vertex ${vertexIndex} must form one cycle or one boundary path.`,
      vertexIndex,
      relatedTriangleIndices: vertexIncidence[vertexIndex],
    });
  }

  return issues;
}
