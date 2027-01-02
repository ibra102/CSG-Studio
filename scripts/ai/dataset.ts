import { executeAIPlan } from "../../src/ai/execute.ts";
import type { Bounds } from "../../src/cad/types.ts";
import { centered, polygonArea, recipes } from "./recipes.ts";
import type { Candidate, Example, Random } from "./recipes.ts";

export const defaultSeed = 20261231;
export const splits = ["train", "validation", "test"] as const;
type Split = typeof splits[number];
type Counts = Record<Split, number>;
type Family = keyof typeof recipes;
type RejectionReason = "duplicate-prompt" | "duplicate-design" | "benchmark-prompt" | "benchmark-design" |
  "plan-failure" | "engine-failure" | "measurement-mismatch";
type Rejected = { family: Family; instruction: string; reason: RejectionReason; detail?: string };

function seededRandom(seed: number): Random {
  let state = seed;
  function integer(min: number, max: number): number {
    state = (state + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return min + Math.floor(((mixed ^ (mixed >>> 14)) >>> 0) * (max - min + 1) / 2 ** 32);
  }
  return { integer, pick: items => items[integer(0, items.length - 1)] };
}

function shuffle<T>(items: T[], random: Random): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = random.integer(0, i);
    [items[i], items[j]] = [items[j], items[i]];
  }
}

export function normalizeInstruction(instruction: string): string {
  return instruction.normalize("NFKC").toLowerCase().replaceAll("×", "x")
    .replace(/(\d)\s*x\s*(?=\d)/g, "$1 x ")
    .replace(/(\d)\s*(mm|deg)(?!\p{L})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}+-]+/gu, " ").trim();
}

/** A conservative design group independent of position, axis permutations, names, and command wording. */
export function geometryKey(bounds: Bounds, volume: number): string {
  const dimensions = bounds.max.map((max, axis) => max - bounds.min[axis]).sort((a, b) => a - b);
  return [volume, ...dimensions].map(value => Number(value.toPrecision(11))).join("/");
}

const benchmarkPrompts = [
  "Describe my box",
  "Set box width to 80 mm",
  "Make a box 50 × 30 × 20 mm, with a hole through the top",
  "Make a box 50×30×20mm, add a 10mm hole through the top",
  "Create a cuboid",
  "Rotate a cylinder",
  "Subtract a cylindrical hole",
  "Create a plate with two holes",
  "Overlapping cubes",
  "Drilled block",
  "Two-hole block",
  "Tilted cylinder",
  "Empty intersection",
  "Non-manifold contact",
];

function reservedGeometry(): ReadonlySet<string> {
  return new Set([
    // Dimensions from the prior audit, plus the project brief's 50 × 30 × 20 mm bore.
    geometryKey(centered(50, 30, 20), 30_000),
    geometryKey(centered(30, 10, 10), 30 * polygonArea(5)),
    ...[5, 7, 10].map(radius => geometryKey(centered(50, 30, 20), 30_000 - 30 * polygonArea(radius))),
    geometryKey(centered(60, 6, 30), 10_800 - 12 * polygonArea(4)),
    // Existing executable demonstrations.
    geometryKey(centered(30, 20, 20), 12_000),
    geometryKey(centered(10, 20, 20), 4_000),
    geometryKey(centered(20, 20, 20), 8_000 - 20 * polygonArea(7)),
    geometryKey(centered(20, 20, 20), 8_000 - 40 * polygonArea(3)),
    geometryKey(centered(20, 20, 20), 8_000 - 20 * polygonArea(5.5) / Math.cos(14 * Math.PI / 180)),
  ]);
}

function close(actual: number, expected: number): boolean {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected));
}

type Verified = { key: string; measured: boolean } | Pick<Rejected, "reason" | "detail">;

function verify(candidate: Candidate): Verified {
  const result = executeAIPlan(candidate.example.output, candidate.example.scene);
  if (!result.ok) {
    return {
      reason: result.code === "STEP_FAILED" ? "engine-failure" : "plan-failure",
      detail: result.code === "STEP_FAILED" ? `${result.cadCode} at step ${result.stepIndex}: ${result.message}` : result.message,
    };
  }
  if ("intentKey" in candidate) {
    return result.status === candidate.example.output.status
      ? { key: candidate.intentKey, measured: false }
      : { reason: "plan-failure", detail: "The engine returned an unexpected plan status." };
  }
  if (result.status !== "executed") return { reason: "plan-failure", detail: "Expected an executable plan." };
  const { target, bounds, volume } = candidate.expected;
  const id = target.startsWith("$") ? result.aliases[target.slice(1)] : target;
  const unchanged = candidate.example.scene.objects.filter(object => object.id !== id);
  const actualObjects = result.scene.objects.filter(object => object.visible);
  const object = actualObjects.find(object => object.id === id);
  if (!object || object.preview.kind !== "ready" || actualObjects.length !== 1 + unchanged.filter(object => object.visible).length) {
    return { reason: "measurement-mismatch", detail: "Expected the target solid and the original visibility of other objects." };
  }
  for (const original of unchanged) {
    const current = result.scene.objects.find(model => model.id === original.id);
    const originalBounds = original.bounds;
    if (!current || current.name !== original.name || current.visible !== original.visible ||
        current.volume !== original.volume || current.preview.kind !== "ready" || !originalBounds ||
        !current.preview.bounds.min.every((value, axis) => value === originalBounds.min[axis]) ||
        !current.preview.bounds.max.every((value, axis) => value === originalBounds.max[axis])) {
      return { reason: "measurement-mismatch", detail: `Unexpected change to existing object ${original.id}.` };
    }
  }
  const actual = object.preview.bounds;
  if (!close(object.volume, volume) || !actual.min.every((n, axis) => close(n, bounds.min[axis])) ||
      !actual.max.every((n, axis) => close(n, bounds.max[axis]))) {
    return {
      reason: "measurement-mismatch",
      detail: JSON.stringify({ expected: { bounds, volume }, actual: { bounds: actual, volume: object.volume } }),
    };
  }
  return { key: geometryKey(bounds, volume), measured: true };
}

export function generateDataset(options: {
  seed?: number;
  perFamily?: Counts;
  excludePrompts?: readonly string[];
} = {}) {
  const seed = options.seed ?? defaultSeed;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) throw new RangeError("Seed must be a uint32 integer.");
  const random = seededRandom(seed);
  const excludedPrompts = new Set([...benchmarkPrompts, ...(options.excludePrompts ?? [])].map(normalizeInstruction));
  const excludedDesigns = reservedGeometry();
  const prompts = new Set<string>();
  const designs = new Set<string>();
  const examples: Record<Split, Example[]> = { train: [], validation: [], test: [] };
  const familyCounts: Partial<Record<Family, Counts>> = {};
  const rejected: Rejected[] = [];
  let verifiedExecutions = 0;

  for (const family of Object.keys(recipes) as Family[]) {
    const [evalCount, makeCandidate] = recipes[family];
    const counts = options.perFamily ?? { train: evalCount * 8, validation: evalCount, test: evalCount };
    if (splits.some(split => !Number.isSafeInteger(counts[split]) || counts[split] < 0)) {
      throw new RangeError("Split counts must be nonnegative safe integers.");
    }
    const target = counts.train + counts.validation + counts.test;
    const accepted: Example[] = [];
    for (let attempt = 0; accepted.length < target && attempt < target * 20; attempt += 1) {
      const candidate = makeCandidate(random);
      const { instruction } = candidate.example;
      const normalized = normalizeInstruction(instruction);
      const failure = (reason: RejectionReason, detail?: string) => rejected.push({ family, instruction, reason, detail });
      if (excludedPrompts.has(normalized)) {
        failure("benchmark-prompt");
        continue;
      }
      if (prompts.has(normalized)) {
        failure("duplicate-prompt");
        continue;
      }
      const checked = verify(candidate);
      if ("reason" in checked) {
        failure(checked.reason, checked.detail);
        continue;
      }
      if (excludedDesigns.has(checked.key)) {
        failure("benchmark-design");
        continue;
      }
      if (designs.has(checked.key)) {
        failure("duplicate-design");
        continue;
      }
      designs.add(checked.key);
      prompts.add(normalized);
      accepted.push(candidate.example);
      if (checked.measured) verifiedExecutions += 1;
    }
    if (accepted.length !== target) throw new Error(`Could not fill ${family}: accepted ${accepted.length} of ${target}.`);

    shuffle(accepted, random);
    let start = 0;
    for (const split of splits) {
      examples[split].push(...accepted.slice(start, start + counts[split]));
      start += counts[split];
    }
    familyCounts[family] = counts;
  }

  const splitCounts = { train: 0, validation: 0, test: 0 };
  const statuses = { ok: 0, clarify: 0, unsupported: 0 };
  const statusBySplit = { train: { ...statuses }, validation: { ...statuses }, test: { ...statuses } };
  for (const split of splits) {
    shuffle(examples[split], random);
    splitCounts[split] = examples[split].length;
    for (const example of examples[split]) statusBySplit[split][example.output.status] += 1;
  }

  const rejectionsByReason: Partial<Record<RejectionReason, number>> = {};
  for (const { reason } of rejected) rejectionsByReason[reason] = (rejectionsByReason[reason] ?? 0) + 1;

  return {
    examples,
    manifest: {
      seed, splitCounts, statusBySplit, familyCounts, verifiedExecutions,
      verifiedBoundingBoxes: verifiedExecutions, verifiedVolumes: verifiedExecutions,
      rejectedCount: rejected.length, rejectionsByReason, rejected,
    },
  };
}
