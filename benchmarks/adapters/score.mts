import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { executeAIPlan } from "../../src/ai/execute.ts";
import { AIPlanValidationError, validateAIPlan } from "../../src/ai/plan.ts";
import type { SceneObject, SceneSnapshot } from "../../src/cad/types.ts";

function meshFingerprint(object: SceneObject): string {
  const mesh = object.preview;
  if (mesh.kind !== "ready") return mesh.kind;
  const vertices: string[] = [];
  // The worker exposes indexed Float32 display coordinates relative to a Float64 world origin.
  for (let i = 0; i < mesh.positions.length; i += 3) {
    vertices.push(mesh.origin.map((origin, axis) => Math.round((origin + mesh.positions[i + axis]) * 10_000)).join(","));
  }
  const faces: string[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [vertices[mesh.indices[i]], vertices[mesh.indices[i + 1]], vertices[mesh.indices[i + 2]]];
    faces.push([a + ";" + b + ";" + c, b + ";" + c + ";" + a, c + ";" + a + ";" + b].sort()[0]);
  }
  return createHash("sha256").update(faces.sort().join("\n")).digest("hex");
}

function displayTopology(object: SceneObject) {
  const mesh = object.preview;
  if (mesh.kind !== "ready") return null;
  const edges = new Map<string, { count: number; direction: number }>();
  let volumeTimesSix = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const face = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    for (let j = 0; j < 3; j += 1) {
      const a = face[j], b = face[(j + 1) % 3];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const edge = edges.get(key) ?? { count: 0, direction: 0 };
      edge.count += 1;
      edge.direction += a < b ? 1 : -1;
      edges.set(key, edge);
    }
    const [a, b, c] = face.map(vertex => 3 * vertex);
    const positions = mesh.positions;
    volumeTimesSix += positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1])
      + positions[a + 1] * (positions[b + 2] * positions[c] - positions[b] * positions[c + 2])
      + positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c]);
  }
  return {
    closedAndConsistent: [...edges.values()].every(edge => edge.count === 2 && edge.direction === 0),
    signedVolume: volumeTimesSix / 6,
  };
}

function measure(scene: SceneSnapshot) {
  return scene.objects.map(object => ({
    id: object.id, name: object.name, visible: object.visible, triangles: object.triangles,
    selected: scene.selection.indexOf(object.id), volume: object.volume,
    bounds: object.preview.kind === "ready" ? object.preview.bounds : null,
    preview: object.preview.kind, mesh: meshFingerprint(object), displayTopology: displayTopology(object),
  }));
}

function canonicalGeometry(objects: ReturnType<typeof measure>, visibleOnly = false) {
  return objects.filter(object => !visibleOnly || object.visible).map(({ visible, selected, mesh, volume }) => {
    const roundedVolume = Math.round(volume * 1e6) / 1e6;
    return JSON.stringify(visibleOnly ? [mesh, roundedVolume] : [visible, selected, mesh, roundedVolume]);
  }).sort();
}

for (const line of readFileSync(process.argv[2] === "-" ? 0 : process.argv[2], "utf-8").trim().split("\n")) {
  const row = JSON.parse(line);
  const gold = validateAIPlan(row.output, row.scene);
  const expected = executeAIPlan(gold, row.scene);
  if (!expected.ok) throw new Error(`Invalid gold case ${row.test_line}: ${expected.message}`);
  let plan = row.plan;
  let schemaError: string | null = row.parseError ?? null;
  if (plan !== null) {
    try {
      plan = validateAIPlan(plan, row.scene);
    } catch (error) {
      if (!(error instanceof AIPlanValidationError)) throw error;
      schemaError = error.message;
      plan = null;
    }
  }
  const actual = plan === null ? null : executeAIPlan(plan, row.scene);
  const goldScene = expected.status === "executed" ? measure(expected.scene) : null;
  const predictedScene = actual?.ok && actual.status === "executed" ? measure(actual.scene) : null;
  function matches(visibleOnly: boolean) {
    return goldScene !== null && predictedScene !== null
      && JSON.stringify(canonicalGeometry(goldScene, visibleOnly)) === JSON.stringify(canonicalGeometry(predictedScene, visibleOnly));
  }
  console.log(JSON.stringify({
    ...row, plan, schemaError, schemaValid: plan !== null, statusMatch: plan?.status === gold.status,
    executed: predictedScene !== null, meshMatch: matches(false), visibleMeshMatch: matches(true),
    goldScene, predictedScene, executionError: actual && !actual.ok ? actual : null,
  }));
}
