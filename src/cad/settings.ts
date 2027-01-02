import type { CadCommand, Primitive } from "./types.ts";

export const MIN_SIZE_MM = 0.001;
export const MAX_SIZE_MM = 10_000;
export const MAX_POSITION_MM = 1_000_000;
export const MAX_RADIAL_SEGMENTS = 64;
export const MAX_SPHERE_WIDTH = 32;
export const MAX_SPHERE_HEIGHT = 16;

export const interactiveBudget = { maxDepth: 128, maxFragments: 50_000, maxWork: 2_000_000 } as const;

export const primitiveDefaults: Record<Primitive["kind"], Primitive> = {
  cube: { kind: "cube", size: 20 },
  cuboid: { kind: "cuboid", width: 50, height: 30, depth: 20 },
  cylinder: { kind: "cylinder", radius: 7, height: 30, segments: 16 },
  cone: { kind: "cone", radius: 10, height: 20, segments: 16 },
  sphere: { kind: "sphere", radius: 10, widthSegments: 8, heightSegments: 4 },
  pyramid: { kind: "pyramid", radius: 10, height: 20, sides: 4 },
};


export const initialBoxCommand = {
  type: "create", unit: "mm", name: "Box 01", primitive: { kind: "cuboid", width: 50, height: 30, depth: 20 },
} as const satisfies CadCommand;
