import type { ExactPoint } from "../math/homogeneous.ts";
import type { Plane } from "../math/plane.ts";
import type { Point3D, ReadonlyTriangleMesh, Triangle } from "../mesh/types.ts";

export type Construction = {
  points: readonly (ExactPoint | undefined)[];
  planes: readonly (Plane | undefined)[];
};
type Record = { construction: Construction; vertices: Point3D[]; triangles: Triangle[] };
const constructions = new WeakMap<ReadonlyTriangleMesh, Record>();

/** Public meshes are mutable. Trust cached construction only while the complete snapshot agrees. */
export function constructionOf(mesh: ReadonlyTriangleMesh): Construction | undefined {
  const record = constructions.get(mesh);
  if (record &&
    record.vertices.length === mesh.vertices.length && record.triangles.length === mesh.triangles.length &&
    record.vertices.every((point, i) => point.every((value, axis) => value === mesh.vertices[i][axis])) &&
    record.triangles.every((face, i) => face.every((value, corner) => value === mesh.triangles[i][corner]))) {
    return record.construction;
  }
  if (record) constructions.delete(mesh);
}

export function rememberConstruction(mesh: ReadonlyTriangleMesh, construction: Construction): void {
  constructions.set(mesh, {
    construction,
    vertices: mesh.vertices.map(point => [...point]),
    triangles: mesh.triangles.map(face => [...face]),
  });
}
