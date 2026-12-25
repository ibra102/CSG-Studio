import { BufferAttribute, BufferGeometry } from "three";
import type { RenderMesh } from "../cad/types.ts";

export function displayGeometry(preview: Extract<RenderMesh, { kind: "ready" }>): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(preview.positions, 3));
  geometry.setIndex(new BufferAttribute(preview.indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}
