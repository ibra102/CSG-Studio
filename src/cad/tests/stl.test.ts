import { cuboid, cube, difference, cylinder, sphere, validateMesh } from "../../engine/geometry.ts";
import type { Point3D, Triangle, TriangleMesh } from "../../engine/geometry.ts";
import { encodeBinaryStl } from "../stl.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function rejects(run: () => unknown, message: string): void {
  let error: unknown;
  try {
    run();
  } catch (caught) {
    error = caught;
  }
  check(error instanceof Error && error.message.includes(message), `Expected ${message}, received ${error}`);
}

function decode(bytes: Uint8Array): TriangleMesh {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = data.getUint32(80, true);
  check(bytes.length === 84 + 50 * count, "Binary STL record count.");
  const mesh: TriangleMesh = { vertices: [], triangles: [] };
  const indices = new Map<string, number>();
  for (let i = 0; i < count; i += 1) {
    const offset = 84 + 50 * i;
    const vector = (start: number): Point3D => [
      data.getFloat32(start, true), data.getFloat32(start + 4, true), data.getFloat32(start + 8, true),
    ];
    const [a, b, c] = [vector(offset + 12), vector(offset + 24), vector(offset + 36)];
    const normal = vector(offset);
    const u = b.map((value, axis) => value - a[axis]);
    const v = c.map((value, axis) => value - a[axis]);
    const orientation = normal[0] * (u[1] * v[2] - u[2] * v[1]) +
      normal[1] * (u[2] * v[0] - u[0] * v[2]) + normal[2] * (u[0] * v[1] - u[1] * v[0]);
    check(orientation > 0 && data.getUint16(offset + 48, true) === 0, "Valid facet orientation and attribute bytes.");
    const triangle = [a, b, c].map(point => {
      const key = point.join(",");
      const found = indices.get(key);
      if (found !== undefined) return found;
      const index = mesh.vertices.push(point) - 1;
      indices.set(key, index);
      return index;
    }) as Triangle;
    mesh.triangles.push(triangle);
  }
  return mesh;
}

const block = cuboid(10, 20, 30);
const stl = encodeBinaryStl(block, [110, 110, 10]);
check(stl.triangleCount === 12 && stl.sourceVolumeMm3 === 6000 && stl.encodedVolumeMm3 === 6000, "Millimeter scale.");
check(JSON.stringify(stl.boundsMm) === JSON.stringify({ min: [105, 95, 0], max: [115, 125, 20] }), "Y-up to Z-up.");
const decoded = decode(stl.bytes);
for (const [i, triangle] of block.triangles.entries()) {
  const rotated = triangle.map(index => {
    const [x, y, z] = block.vertices[index];
    return [x + 110, 110 - z, y + 10];
  });
  check(JSON.stringify(rotated) === JSON.stringify(decoded.triangles[i].map(index => decoded.vertices[index])),
    "Positive 90° rotation preserves each ordered facet.");
}

const cut = difference(sphere(10, 8, 4), cylinder(7, 30, 16));
const roundTrip = encodeBinaryStl(cut);
check(validateMesh(decode(roundTrip.bytes)).length === 0, "A curved Boolean result survives as a closed oriented STL.");
check(Math.abs(roundTrip.encodedVolumeMm3 - roundTrip.sourceVolumeMm3) < 0.001, "Curved volume round trip.");
rejects(() => encodeBinaryStl({ vertices: [], triangles: [] }), "nonempty");
rejects(() => encodeBinaryStl({ ...block, triangles: block.triangles.slice(1) }), "BOUNDARY_EDGE");
rejects(() => encodeBinaryStl(cube(2), [1e9, 0, 0]), "vertex precision");
rejects(() => encodeBinaryStl(cube(0.000002), [110, 110, 10]), "merges distinct");
