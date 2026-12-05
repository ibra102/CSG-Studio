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
  code: "DEGENERATE_TRIANGLE" | "INVALID_VERTEX_INDEX" | "BOUNDARY_EDGE" | "NON_MANIFOLD_EDGE";
  message: string;
  triangleIndex?: number;
  edge?: Edge;
};
