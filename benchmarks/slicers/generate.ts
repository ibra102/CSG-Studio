import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeBinaryStl } from "../../src/cad/stl.ts";
import {
  cube, cuboid, cylinder, difference, getBoundingBox, sphere, transformMesh, translateMesh, union,
} from "../../src/engine/geometry.ts";
import type { Point3D, TriangleMesh } from "../../src/engine/geometry.ts";

const move = (mesh: TriangleMesh, x: number, y: number, z: number) => translateMesh(mesh, [x, y, z]);
const block = (x: number, y: number, z: number, at: Point3D) => translateMesh(cuboid(x, y, z), at);
const xBore = (radius: number, length: number) => transformMesh(cylinder(radius, length, 24), {
  linear: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
  translation: [0, 0, 0],
});

const slab = cuboid(40, 18, 28);
const bracket = union(block(38, 6, 24, [0, 3, 0]), block(6, 30, 24, [-16, 15, 0]));
const baseHoles = [-6, 6].reduce((mesh, z) => difference(mesh, move(cylinder(2.8, 10, 24), 10, 3, z)), bracket);
const mechanicalBracket = [-6, 6].reduce((mesh, z) => difference(mesh, move(xBore(2.8, 10), -16, 21, z)), baseHoles);
const tower = block(8, 24, 16, [-8, 12, 0]);
const lowerShelf = union(tower, block(18, 4, 16, [-1, 10, 0]));
const overhang = union(lowerShelf, block(28, 4, 16, [4, 22, 0]));

const models = [
  ["calibration-cube", cube(20)],
  ["hollow-cylinder", difference(cylinder(14, 22, 48), cylinder(10, 26, 48))],
  ["two-through-holes", difference(
    difference(slab, move(cylinder(4, 24, 24), -10, 0, -3)),
    move(cylinder(5, 24, 24), 10, 0, 3),
  )],
  ["mechanical-bracket", mechanicalBracket],
  ["overhang-test", overhang],
  ["sphere-cylinder", union(sphere(10, 8, 4), cylinder(7, 30, 16))],
] as const;

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node benchmarks/slicers/generate.ts OUTPUT_DIRECTORY");
mkdirSync(folder, { recursive: true });
const manifest = models.map(([model, mesh]) => {
  const bounds = getBoundingBox(mesh)!;
  // Center the same file on the common 220 mm bed, with its lowest point at Z=0.
  const offset: Point3D = [
    110 - (bounds.min[0] + bounds.max[0]) / 2,
    110 + (bounds.min[2] + bounds.max[2]) / 2,
    -bounds.min[1],
  ];
  const { bytes, ...metrics } = encodeBinaryStl(mesh, offset);
  const file = `${model}.stl`;
  const maxExtentErrorMm = Math.max(...[0, 2, 1].map((sourceAxis, axis) => Math.abs(
    (bounds.max[sourceAxis] - bounds.min[sourceAxis]) - (metrics.boundsMm.max[axis] - metrics.boundsMm.min[axis]),
  )));
  const relativeVolumeError = Math.abs(metrics.encodedVolumeMm3 / metrics.sourceVolumeMm3 - 1);
  if (maxExtentErrorMm > 0.0001 || relativeVolumeError > 0.00001) {
    throw new Error(`${model} exceeded the benchmark STL precision budget.`);
  }
  writeFileSync(join(folder, file), bytes);
  return {
    model, file, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length,
    offsetMm: offset, ...metrics, maxExtentErrorMm, relativeVolumeError,
  };
});
writeFileSync(join(folder, "models.json"), JSON.stringify(manifest, null, 2) + "\n");
