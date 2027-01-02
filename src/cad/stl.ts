import {
  calculateTriangleNormal, dot, meshSignedVolume,
} from "../engine/geometry.ts";
import type { Point3D, ReadonlyTriangleMesh } from "../engine/geometry.ts";
import { BooleanBudget } from "../engine/csg/budget.ts";
import { prepareOperand } from "../engine/csg/solid.ts";
import type { Bounds, Triple } from "./types.ts";

export type BinaryStl = {
  bytes: Uint8Array;
  boundsMm: Bounds;
  triangleCount: number;
  sourceVolumeMm3: number;
  encodedVolumeMm3: number;
  maxVertexErrorMm: number;
};

const maxExportErrorMm = 0.001;

// STL has no unit field. Coordinates here are already millimeters.
export function encodeBinaryStl(
  mesh: ReadonlyTriangleMesh, offsetMm: Triple = [0, 0, 0],
): BinaryStl {
  if (offsetMm.length !== 3 || !offsetMm.every(Number.isFinite)) {
    throw new RangeError("STL placement requires a finite XYZ offset in millimeters.");
  }
  const source = prepareOperand(mesh, "STL source", new BooleanBudget({}));
  if (!source.bounds) throw new RangeError("STL export requires a nonempty solid.");

  const { triangles } = source.mesh;
  // Positive 90° about X maps CAD Y-up to printer Z-up and preserves winding.
  const rotated = source.mesh.vertices.map(([x, y, z]): Point3D => [x, -z, y]);
  const authored = { triangles, vertices: rotated };
  const referenced = new Set(triangles.flat());
  let maxVertexErrorMm = 0;
  const stored = {
    triangles,
    vertices: rotated.map((point, index): Point3D => {
      if (!referenced.has(index)) return point;
      const x = Math.fround(point[0] + offsetMm[0]);
      const y = Math.fround(point[1] + offsetMm[1]);
      const z = Math.fround(point[2] + offsetMm[2]);
      // Subtract the placement first so loss in the translation is included.
      const error = Math.hypot(
        (x - offsetMm[0]) - point[0], (y - offsetMm[1]) - point[1], (z - offsetMm[2]) - point[2],
      );
      maxVertexErrorMm = Math.max(maxVertexErrorMm, error);
      return [x, y, z];
    }),
  };
  if (!(maxVertexErrorMm <= maxExportErrorMm)) {
    throw new RangeError(`Binary STL placement loses more than ${maxExportErrorMm} mm of vertex precision.`);
  }
  const usedPositions = new Set([...referenced].map(index => stored.vertices[index].join(",")));
  if (usedPositions.size !== referenced.size) {
    throw new RangeError("Binary STL precision merges distinct indexed vertices.");
  }
  // Validate the actual Float32 triangles that readers will receive.
  const encoded = prepareOperand(stored, "Binary STL", new BooleanBudget({}));
  const bytes = new Uint8Array(84 + 50 * triangles.length);
  bytes.set(new TextEncoder().encode("CSG Studio | binary STL | XYZ mm | Z-up"));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, triangles.length, true);
  triangles.forEach((triangle, index) => {
    const normal = calculateTriangleNormal(stored, index);
    if (dot(normal, calculateTriangleNormal(authored, index)) <= 0) {
      throw new RangeError(`Binary STL precision reverses triangle ${index}.`);
    }
    const values = [...normal, ...triangle.flatMap(vertex => stored.vertices[vertex])];
    values.forEach((value, i) => view.setFloat32(84 + 50 * index + 4 * i, value, true));
  });

  return {
    bytes,
    boundsMm: encoded.bounds!,
    triangleCount: triangles.length,
    sourceVolumeMm3: meshSignedVolume(source.mesh),
    encodedVolumeMm3: meshSignedVolume(stored),
    maxVertexErrorMm,
  };
}
