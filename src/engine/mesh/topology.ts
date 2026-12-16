import type { Edge, Triangle, TriangleMesh } from "./types.ts";

export type EdgeUse = {
  triangleIndex: number;
  direction: 1 | -1;
};

export type EdgeIncidence = {
  edge: Edge;
  incidents: EdgeUse[];
};

export function getTriangleEdges(triangle: Triangle): Edge[] {
  const [a, b, c] = triangle;
  return [[a, b], [b, c], [c, a]];
}

export function edgeKey(edge: Edge): string {
  const [start, end] = edge;
  return start < end ? `${start}-${end}` : `${end}-${start}`;
}

/** One use per triangle. On a repeated side, the first traversal supplies its direction. */
export function getEdgeIncidence(
  mesh: TriangleMesh,
  triangleIndices?: ReadonlySet<number>,
): Map<string, EdgeIncidence> {
  const edges = new Map<string, EdgeIncidence>();
  for (const triangleIndex of triangleIndices ?? mesh.triangles.keys()) {
    for (const directedEdge of getTriangleEdges(mesh.triangles[triangleIndex])) {
      const [start, end] = directedEdge;
      const key = edgeKey(directedEdge);
      let incidence = edges.get(key);
      if (!incidence) {
        incidence = { edge: start <= end ? directedEdge : [end, start], incidents: [] };
        edges.set(key, incidence);
      }
      const { incidents } = incidence;
      if (incidents.at(-1)?.triangleIndex !== triangleIndex) {
        incidents.push({ triangleIndex, direction: start <= end ? 1 : -1 });
      }
    }
  }
  return edges;
}

export function countEdgeUsage(mesh: TriangleMesh): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [key, { incidents }] of getEdgeIncidence(mesh)) {
    counts.set(key, incidents.length);
  }
  return counts;
}

export function hasClosedEdgeConnectivity(mesh: TriangleMesh): boolean {
  if (mesh.triangles.length === 0) return false;
  for (const { incidents } of getEdgeIncidence(mesh).values()) {
    if (incidents.length !== 2) return false;
  }
  return true;
}

export function getBoundaryEdges(mesh: TriangleMesh, edges = getEdgeIncidence(mesh)): EdgeIncidence[] {
  return [...edges.values()].filter(({ incidents }) => incidents.length === 1);
}

export function getNonManifoldEdges(mesh: TriangleMesh, edges = getEdgeIncidence(mesh)): EdgeIncidence[] {
  return [...edges.values()].filter(({ incidents }) => incidents.length > 2);
}

export function getInconsistentWindingEdges(
  mesh: TriangleMesh,
  edges = getEdgeIncidence(mesh),
): EdgeIncidence[] {
  return [...edges.values()].filter(({ incidents }) =>
    incidents.length === 2 && incidents[0].direction === incidents[1].direction
  );
}

export function hasConsistentWinding(mesh: TriangleMesh): boolean {
  return getInconsistentWindingEdges(mesh).length === 0;
}

function buildTriangleAdjacency(
  triangleCount: number,
  edges: Map<string, EdgeIncidence>,
  connectAllNeighbors: boolean,
): Set<number>[] {
  const adjacency = Array.from({ length: triangleCount }, () => new Set<number>());
  for (const { incidents } of edges.values()) {
    for (let i = 1; i < incidents.length; i += 1) {
      const a = incidents[i].triangleIndex;
      // A star connects the same component in linear time, even for an overfull edge.
      const neighborCount = connectAllNeighbors ? i : 1;
      for (let j = 0; j < neighborCount; j += 1) {
        const b = incidents[j].triangleIndex;
        adjacency[a].add(b);
        adjacency[b].add(a);
      }
    }
  }
  return adjacency;
}

/** All triangles sharing at least one edge, including on an overfull edge. */
export function getTriangleAdjacency(mesh: TriangleMesh, edges = getEdgeIncidence(mesh)): number[][] {
  return buildTriangleAdjacency(mesh.triangles.length, edges, true).map(neighbors => [...neighbors]);
}

export function getVertexAdjacency(mesh: TriangleMesh, edges = getEdgeIncidence(mesh)): number[][] {
  const adjacency: number[][] = Array.from({ length: mesh.vertices.length }, () => []);
  for (const { edge: [a, b] } of edges.values()) {
    if (a !== b) {
      adjacency[a].push(b);
      adjacency[b].push(a);
    }
  }
  return adjacency;
}

export function getVertexTriangleIncidence(
  mesh: TriangleMesh,
  triangleIndices?: ReadonlySet<number>,
): number[][] {
  const incidence: number[][] = Array.from({ length: mesh.vertices.length }, () => []);
  for (const triangleIndex of triangleIndices ?? mesh.triangles.keys()) {
    for (const vertex of new Set(mesh.triangles[triangleIndex])) {
      incidence[vertex].push(triangleIndex);
    }
  }
  return incidence;
}

/** Inspect the link of each used vertex. A manifold link is one cycle or one boundary path. */
export function getNonManifoldVertices(
  mesh: TriangleMesh,
  vertexIncidence = getVertexTriangleIncidence(mesh),
): number[] {
  const nonManifoldVertices: number[] = [];
  for (const [vertex, triangles] of vertexIncidence.entries()) {
    if (triangles.length === 0) continue;

    // Each incident triangle contributes its opposite edge to this vertex's link.
    const link = new Map<number, number[]>();
    for (const triangleIndex of triangles) {
      const neighbors = mesh.triangles[triangleIndex].filter(index => index !== vertex);
      if (neighbors.length !== 2 || neighbors[0] === neighbors[1]) continue;
      const [a, b] = neighbors;
      if (!link.has(a)) link.set(a, []);
      if (!link.has(b)) link.set(b, []);
      link.get(a)!.push(b);
      link.get(b)!.push(a);
    }

    let endpoints = 0;
    let hasInvalidDegree = false;
    for (const neighbors of link.values()) {
      if (neighbors.length === 1) endpoints += 1;
      if (neighbors.length > 2 || (neighbors.length === 2 && neighbors[0] === neighbors[1])) {
        hasInvalidDegree = true;
      }
    }

    const firstNeighbor = link.keys().next().value;
    if (firstNeighbor === undefined || hasInvalidDegree || (endpoints !== 0 && endpoints !== 2)) {
      nonManifoldVertices.push(vertex);
      continue;
    }
    const visited = new Set<number>([firstNeighbor]);
    const stack = [firstNeighbor];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const next of link.get(current)!) {
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }
    if (visited.size !== link.size) nonManifoldVertices.push(vertex);
  }
  return nonManifoldVertices;
}

/** Components contain original triangle indices connected through shared edges. */
export function getConnectedComponents(mesh: TriangleMesh, edges = getEdgeIncidence(mesh)): number[][] {
  const adjacency = buildTriangleAdjacency(mesh.triangles.length, edges, false);
  const visited = new Uint8Array(adjacency.length);
  const components: number[][] = [];

  for (let start = 0; start < adjacency.length; start += 1) {
    if (visited[start]) continue;
    const component: number[] = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length > 0) {
      const triangle = stack.pop()!;
      component.push(triangle);
      for (const neighbor of adjacency[triangle]) {
        if (!visited[neighbor]) {
          visited[neighbor] = 1;
          stack.push(neighbor);
        }
      }
    }
    components.push(component);
  }
  return components;
}
