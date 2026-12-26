export type Point3D = [number, number, number];
export type Vector3D = [number, number, number];
export type Triangle = [number, number, number];
export type Quad = [number, number, number, number];
export type Edge = [number, number];

export type TriangleMesh = {
  vertices: Point3D[];
  triangles: Triangle[];
};

export type ReadonlyTriangleMesh = {
  readonly vertices: readonly Readonly<Point3D>[];
  readonly triangles: readonly Readonly<Triangle>[];
};

export function hasMeshArrays(
  value: unknown,
): value is { readonly vertices: readonly unknown[]; readonly triangles: readonly unknown[] } {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    "vertices" in value && Array.isArray(value.vertices) &&
    "triangles" in value && Array.isArray(value.triangles);
}

export type MeshValidationIssue = {
  code:
    | "INVALID_MESH_CONTAINER"
    | "NON_FINITE_VERTEX_COORDINATE"
    | "UNSUPPORTED_VERTEX_COORDINATE"
    | "INVALID_VERTEX_INDEX"
    | "REPEATED_VERTEX_INDEX"
    | "DEGENERATE_TRIANGLE"
    | "NON_FINITE_TRIANGLE_GEOMETRY"
    | "DUPLICATE_TRIANGLE"
    | "BOUNDARY_EDGE"
    | "NON_MANIFOLD_EDGE"
    | "NON_MANIFOLD_VERTEX"
    | "INCONSISTENT_WINDING";
  message: string;
  vertexIndex?: number;
  triangleIndex?: number;
  edge?: Edge;
  relatedTriangleIndices?: number[];
};
