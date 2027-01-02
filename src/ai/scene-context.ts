import type { Bounds, CadJournalEntry, ObjectId, SceneObject, SceneSnapshot } from "../cad/types.ts";

type AIObject = Pick<SceneObject, "id" | "name" | "kind" | "visible" | "volume" | "canResetRotation"> & {
  readonly bounds: Bounds | null;
};

export type AIScene = {
  readonly objects: readonly AIObject[];
  readonly selection: readonly ObjectId[];
  readonly replay: readonly CadJournalEntry[];
};

export function summarizeAIObject({ id, name, kind, visible, volume, canResetRotation, preview }: SceneObject): AIObject {
  return { id, name, kind, visible, volume, canResetRotation, bounds: preview.kind === "ready" ? preview.bounds : null };
}

export function summarizeAIScene(snapshot: SceneSnapshot, replay: readonly CadJournalEntry[]): AIScene {
  return { objects: snapshot.objects.map(summarizeAIObject), selection: [...snapshot.selection], replay };
}
