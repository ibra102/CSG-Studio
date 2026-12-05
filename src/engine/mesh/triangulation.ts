import type { Quad, Triangle } from "./types.ts";

export function triangulateQuad(quad: Quad): Triangle[] {
  const [a, b, c, d] = quad;
  return [
    [a, b, c],
    [a, c, d],
  ];
}

export function triangulateFaces(faces: Quad[]): Triangle[] {
  const triangles: Triangle[] = [];
  for (const face of faces) {
    triangles.push(...triangulateQuad(face));
  }
  return triangles;
}
