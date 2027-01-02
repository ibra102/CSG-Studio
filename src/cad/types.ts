import type { AIPlan } from "../ai/plan.ts";

export type ObjectId = string;
export type Triple = readonly [number, number, number];
export type Axis = "x" | "y" | "z";
export type BooleanOperation = "union" | "intersection" | "difference";

export type Primitive =
  | { kind: "cube"; size: number }
  | { kind: "cuboid"; width: number; height: number; depth: number }
  | { kind: "cylinder" | "cone"; radius: number; height: number; segments: number }
  | { kind: "sphere"; radius: number; widthSegments: number; heightSegments: number }
  | { kind: "pyramid"; radius: number; height: number; sides: number };

export type DemoId = "cubes" | "drilled" | "two-holes" | "mixed" | "empty" | "failure";

export type CadCommand =
  | { type: "create"; primitive: Primitive; unit: "mm"; name?: string }
  | { type: "translate"; id: ObjectId; offset: Triple; unit: "mm" }
  | { type: "rotate"; id: ObjectId; axis: Axis; angle: number; unit: "deg" }
  | { type: "resetRotation"; id: ObjectId }
  | { type: "scale"; id: ObjectId; factors: Triple; anchor?: "center" | "base" }
  | { type: "boolean"; operation: BooleanOperation; a: ObjectId; b: ObjectId; name?: string }
  | { type: "rename"; id: ObjectId; name: string }
  | { type: "delete"; id: ObjectId }
  | { type: "visibility"; id: ObjectId; visible: boolean }
  | { type: "select"; ids: readonly ObjectId[] }
  | { type: "demo"; demo: DemoId }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "inspect" };

export type Bounds = Readonly<{ min: Triple; max: Triple }>;
export type RenderMesh =
  | { kind: "ready"; origin: Triple; bounds: Bounds; positions: Float32Array; indices: Uint32Array }
  | { kind: "empty" }
  | { kind: "invalid"; reason: string };

export type SceneObject = Readonly<{
  id: ObjectId;
  name: string;
  kind: Primitive["kind"] | BooleanOperation;
  visible: boolean;
  canResetRotation: boolean;
  revision: number;
  triangles: number;
  volume: number;
  preview: RenderMesh;
}>;

export type SceneSnapshot = Readonly<{
  revision: number;
  objects: readonly SceneObject[];
  selection: readonly ObjectId[];
  canUndo: boolean;
  canRedo: boolean;
}>;

export type CadErrorCode =
  | "INVALID_COMMAND" | "INVALID_OPERAND" | "AMBIGUOUS_GEOMETRY" | "UNSUPPORTED_TOPOLOGY"
  | "RECONSTRUCTION_FAILED" | "RESOURCE_LIMIT" | "WORKER_FAILED" | "CANCELLED";

export type CadOutcome =
  | { ok: true; scene: SceneSnapshot; message: string; createdId?: ObjectId }
  | { ok: false; code: CadErrorCode; message: string };

// Journal transactions are an editor protocol. They are never allowed as AIPlan steps.
export type CadJournalEntry = CadCommand | { type: "applyAIPlan"; plan: Extract<AIPlan, { status: "ok" }> };
export type CadRequest = { id: number; command: CadJournalEntry; replay?: readonly CadJournalEntry[] };
export type CadReply = { id: number; outcome: CadOutcome; fatal?: boolean };

export const emptyScene: SceneSnapshot = { revision: 0, objects: [], selection: [], canUndo: false, canRedo: false };
