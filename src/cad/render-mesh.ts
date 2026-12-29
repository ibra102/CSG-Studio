import type { ReadonlyTriangleMesh } from "../engine/geometry.ts";
import type { RenderMesh, Triple } from "./types.ts";

/** Only disposable display arrays leave the computational scene. */
export function buildRenderMesh(mesh: ReadonlyTriangleMesh): RenderMesh {
  if (!mesh.triangles.length) return mesh.vertices.length
    ? { kind: "invalid", reason: "The mesh has vertices but no faces." }
    : { kind: "empty" };

  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const point of mesh.vertices) {
    if (!Array.isArray(point) || point.length !== 3 || ![point[0], point[1], point[2]].every(Number.isFinite)) {
      return { kind: "invalid", reason: "A display vertex has invalid coordinates." };
    }
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }

  const origin: Triple = [
    (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2,
  ];
  const positions = new Float32Array(mesh.vertices.length * 3);
  mesh.vertices.forEach((point, i) => point.forEach((value, axis) => { positions[3 * i + axis] = value - origin[axis]; }));
  const indices = new Uint32Array(mesh.triangles.length * 3);

  const faceNormal = (a: Triple, b: Triple, c: Triple): Triple => [
    (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
    (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  ];
  const local = (index: number): Triple => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
  let indexCount = 0;
  for (let i = 0; i < mesh.triangles.length; i += 1) {
    const face = mesh.triangles[i];
    if (!Array.isArray(face) || face.length !== 3 ||
      ![face[0], face[1], face[2]].every(index => Number.isInteger(index) && index >= 0 && index < mesh.vertices.length)) {
      return { kind: "invalid", reason: "A display face has invalid vertex indices." };
    }
    const [a, b, c] = face;
    const original = faceNormal(mesh.vertices[a], mesh.vertices[b], mesh.vertices[c]);
    const gpuPoints = [local(a), local(b), local(c)] as const;
    const displayed = faceNormal(...gpuPoints);
    if (!(displayed[0] * original[0] + displayed[1] * original[1] + displayed[2] * original[2] > 0)) {
      // A cut can produce a sliver thinner than the Float32 rounding at its vertices.
      // Omit only that display face if its altitude is within rounding distance.
      const points = [mesh.vertices[a], mesh.vertices[b], mesh.vertices[c]];
      const longestEdge = Math.max(...points.map((point, j) =>
        Math.hypot(...point.map((v, axis) => v - points[(j + 1) % 3][axis]))));
      const rounding = Math.max(...points.map((point, j) =>
        Math.hypot(...point.map((v, axis) => (v - origin[axis]) - gpuPoints[j][axis]))));
      const areaTwice = Math.hypot(...original);
      if (areaTwice > 0 && areaTwice <= 4 * longestEdge * rounding) continue;
      return { kind: "invalid", reason: "This mesh is too fine to display reliably at GPU precision." };
    }
    indices.set(face, indexCount);
    indexCount += 3;
  }
  if (!indexCount) return { kind: "invalid", reason: "No faces are visible at GPU precision." };
  return { kind: "ready", bounds: { min, max }, origin, positions, indices: indices.subarray(0, indexCount) };
}
