import type { TriangleMesh } from "../mesh/types.ts";
import { pyramid } from "./pyramid.ts";

export function cone(radius: number = 1, height: number = 2, segments: number = 32): TriangleMesh {
  return pyramid(segments, radius, height);
}
