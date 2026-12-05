import type { Edge, Triangle, TriangleMesh } from "./types.ts";

export function getTriangleEdges(triangle: Triangle): Edge[] {
  const [a, b, c] = triangle;
  return [[a, b], [b, c], [c, a]];
}

export function edgeKey(edge: Edge): string {
  const [start, end] = edge;
  return start < end ? `${start}-${end}` : `${end}-${start}`;
}

export function countEdgeUsage(mesh: TriangleMesh): Map<string, number> {
  const edgeCounts = new Map<string, number>();

  for (const triangle of mesh.triangles) {
    // A repeated side in a degenerate triangle still belongs to just that triangle.
    const triangleEdgeKeys = new Set(getTriangleEdges(triangle).map(edgeKey));
    for (const key of triangleEdgeKeys) {
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }

  return edgeCounts;
}

export function hasClosedEdgeConnectivity(mesh: TriangleMesh): boolean {
  if (mesh.triangles.length === 0) {
    return false;
  }

  for (const count of countEdgeUsage(mesh).values()) {
    if (count !== 2) {
      return false;
    }
  }

  return true;
}
