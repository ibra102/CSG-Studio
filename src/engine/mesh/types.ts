export type Point3D = [number, number, number];
export type Vector3D = [number, number, number];
export type Triangle = [number, number, number];
export type Quad = [number, number, number, number];
export type Edge = [number, number];

export type TriangleMesh = {
  vertices: Point3D[];
  triangles: Triangle[];
};

export type MeshValidationIssue = {
  code:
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
