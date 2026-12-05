import { triangleArea } from "./measurements.ts";
import { hasValidVertexIndices } from "./normals.ts";
import { countEdgeUsage } from "./topology.ts";
import type { MeshValidationIssue, Triangle, TriangleMesh } from "./types.ts";

export function validateMesh(mesh: TriangleMesh): MeshValidationIssue[] {
  const issues: MeshValidationIssue[] = [];
  const validTriangles: Triangle[] = [];

  for (const [triangleIndex, triangle] of mesh.triangles.entries()) {
    if (!hasValidVertexIndices(mesh, triangle)) {
      issues.push({
        code: "INVALID_VERTEX_INDEX",
        message: `Triangle ${triangleIndex} references a vertex outside the mesh.`,
        triangleIndex,
      });
      continue;
    }

    validTriangles.push(triangle);
    if (triangleArea(mesh, triangleIndex) === 0) {
      issues.push({
        code: "DEGENERATE_TRIANGLE",
        message: `Triangle ${triangleIndex} has zero area.`,
        triangleIndex,
      });
    }
  }

  const edgeCounts = countEdgeUsage({ vertices: mesh.vertices, triangles: validTriangles });
  for (const [key, count] of edgeCounts) {
    const [start, end] = key.split("-").map(Number);
    if (count === 1) {
      issues.push({
        code: "BOUNDARY_EDGE",
        message: `Edge ${key} is used by one triangle and is boundary geometry.`,
        edge: [start, end],
      });
    } else if (count > 2) {
      issues.push({
        code: "NON_MANIFOLD_EDGE",
        message: `Edge ${key} is used by ${count} triangles and is non-manifold.`,
        edge: [start, end],
      });
    }
  }

  return issues;
}
