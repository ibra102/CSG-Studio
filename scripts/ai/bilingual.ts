import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { executeAIPlan } from "../../src/ai/execute.ts";
import { validateAIPlan } from "../../src/ai/plan.ts";
import { arabicStyle, renderArabic } from "./arabic-templates.ts";
import type { ArabicStyle, Family } from "./arabic-templates.ts";
import { normalizeInstruction } from "./dataset.ts";
import type { Example } from "./recipes.ts";

export const sourceDirectory = new URL("../../datasets/ai/", import.meta.url);
export const bilingualDirectory = new URL("../../datasets/ai-bilingual/", import.meta.url);
export const bilingualSplits = ["train", "validation"] as const;
type Split = typeof bilingualSplits[number];

const sourceHashes = {
  "README.md": "9534ae3e5199f36e5766473af6e17a6af4e6ce2ffa29a831693c0ea9b6d6a756",
  "manifest.json": "18d49bd6d620dddf8aa133fd7c51d257db7925589e0a6835d31056f03f7707d4",
  "test.jsonl": "91e8bbd2ecd5a6094072059fc48c0ec4324b0361ac6e9eb2511a57211fe48312",
  "train.jsonl": "9f1041a8da77f060e348aa0905ed63dbf2b4a89239d70c2c522ddd00847ae0bd",
  "validation.jsonl": "98f2cd5a0b792108e06c6e3e88f065e8032f63e69e799d9e5a169157d9f6a5d3",
} as const;

type SourceManifest = {
  seed: number;
  splitCounts: Record<Split | "test", number>;
  familyCounts: Record<Family, Record<Split, number>>;
};

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function readSource() {
  return Object.fromEntries(Object.entries(sourceHashes).map(([name, expectedHash]) => {
    const bytes = readFileSync(new URL(name, sourceDirectory));
    if (sha256(bytes) !== expectedHash) throw new Error(`English source hash changed: ${name}`);
    return [name, bytes.toString("utf8")];
  })) as Record<keyof typeof sourceHashes, string>;
}

function lines(jsonl: string): string[] {
  return jsonl.trimEnd().split("\n");
}

function westernDigits(text: string): string {
  return text.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660)).replaceAll("٫", ".");
}

function promptKey(text: string): string {
  return normalizeInstruction(westernDigits(text)
    .replace(/\p{M}|ـ/gu, "").replace(/[أإآ]/g, "ا"));
}

function numbers(text: string): Set<number> {
  return new Set((westernDigits(text).match(/[-+]?\d+(?:\.\d+)?/g) ?? []).map(Number));
}

function planKey(example: Example): string | undefined {
  if (example.output.status !== "ok") return undefined;
  return JSON.stringify([example.scene.replay, example.output.steps]);
}

function verifyPair(english: Example, arabic: Example, location: string): void {
  const check = (condition: unknown, issue: string) => {
    if (!condition) throw new Error(`${location}: ${issue}`);
  };
  check(/\p{Script=Arabic}/u.test(arabic.instruction), "Expected an Arabic instruction.");
  check(isDeepStrictEqual(english.scene, arabic.scene), "The scene or its replay changed.");
  check(english.output.status === arabic.output.status, "The plan status changed.");
  const renderedNumbers = numbers(arabic.instruction);
  check([...numbers(english.instruction)].every(number => renderedNumbers.has(number)), "An explicit numeric value was lost.");

  const original = validateAIPlan(english.output, english.scene);
  const localized = validateAIPlan(arabic.output, arabic.scene);
  const en = executeAIPlan(original, english.scene);
  const ar = executeAIPlan(localized, arabic.scene);
  if (!en.ok || !ar.ok) {
    throw new Error(`${location}: Headless replay failed: ${JSON.stringify([en, ar].filter(result => !result.ok))}`);
  }

  if (original.status === "ok") {
    check(isDeepStrictEqual(original, localized), "The executable plan changed.");
    check(en.status === "executed" && ar.status === "executed" && isDeepStrictEqual(en, ar),
      "The two executions returned different scenes or aliases.");
    for (const object of english.scene.objects) {
      if (english.instruction.includes(object.name)) {
        check(arabic.instruction.includes(`«${object.name}»`), `Missing exact scene object name: ${object.name}`);
      }
    }
  } else if (original.status === "clarify" && localized.status === "clarify") {
    check(/\p{Script=Arabic}/u.test(localized.question) && localized.question !== original.question &&
      ar.status === "clarify" && ar.question === localized.question, "The clarification was not localized and preserved.");
  } else if (original.status === "unsupported" && localized.status === "unsupported") {
    check(/\p{Script=Arabic}/u.test(localized.reason) && localized.reason !== original.reason &&
      ar.status === "unsupported" && ar.reason === localized.reason, "The unsupported reason was not localized and preserved.");
  }
}

function count(keys: readonly string[], initial = 0): Record<string, number> {
  return Object.fromEntries(keys.map(key => [key, initial]));
}

function distribution(families: Family[]) {
  return {
    languages: { en: 0, ar: 0 },
    constructions: Object.fromEntries(families.map(family => [family, { en: 0, ar: 0 }])),
    planStatuses: { en: { ok: 0, clarify: 0, unsupported: 0 }, ar: { ok: 0, clarify: 0, unsupported: 0 } },
    arabic: {
      register: count(["msa", "palestinian"]),
      numerals: count(["western", "arabicIndic"]),
      notation: count(["arabic", "mixed"]),
      wording: count(["first", "second"]),
    },
  };
}

function recordStyle(stats: ReturnType<typeof distribution>, style: ArabicStyle): void {
  stats.arabic.register[style.register] += 1;
  stats.arabic.numerals[style.numerals] += 1;
  stats.arabic.notation[style.notation] += 1;
  stats.arabic.wording[style.wording] += 1;
}

export function generateBilingualDataset() {
  const source = readSource();
  const legacy = JSON.parse(source["manifest.json"]) as SourceManifest;
  const families = Object.keys(legacy.familyCounts) as Family[];
  const heldOut = lines(source["test.jsonl"]).map(line => JSON.parse(line) as Example);
  const reservedPrompts = new Set(heldOut.map(example => promptKey(example.instruction)));
  const reservedPlans = new Set(heldOut.map(planKey).filter(key => key !== undefined));
  const seenPrompts = new Set(reservedPrompts);
  const files = { train: "", validation: "" };
  const splitCounts = { train: 0, validation: 0 };
  const distributions = { train: distribution(families), validation: distribution(families) };
  const validation = { labelsValidated: 0, executedRecords: 0, matchingExecutablePairs: 0, localizedTextResponses: 0 };

  for (const split of bilingualSplits) {
    const englishLines = lines(source[`${split}.jsonl`]);
    if (englishLines.length !== legacy.splitCounts[split]) throw new Error(`Unexpected English ${split} count.`);
    const stats = distributions[split];
    const records: string[] = [];
    for (const [index, line] of englishLines.entries()) {
      const english = JSON.parse(line) as Example;
      const style = arabicStyle(index);
      const { family, example: arabic } = renderArabic(english, style);
      const location = `${split} English line ${index + 1}`;
      for (const example of [english, arabic]) {
        const key = promptKey(example.instruction);
        if (!key || seenPrompts.has(key)) throw new Error(`${location}: Duplicate instruction or held-out prompt.`);
        seenPrompts.add(key);
        const plan = planKey(example);
        if (plan !== undefined && reservedPlans.has(plan)) throw new Error(`${location}: Held-out executable design.`);
      }
      verifyPair(english, arabic, location);
      validation.labelsValidated += 2;
      if (english.output.status === "ok") {
        validation.executedRecords += 2;
        validation.matchingExecutablePairs += 1;
      } else {
        validation.localizedTextResponses += 1;
      }
      stats.languages.en += 1;
      stats.languages.ar += 1;
      stats.constructions[family].en += 1;
      stats.constructions[family].ar += 1;
      stats.planStatuses.en[english.output.status] += 1;
      stats.planStatuses.ar[arabic.output.status] += 1;
      recordStyle(stats, style);
      records.push(line, JSON.stringify(arabic));
    }

    for (const family of families) {
      if (stats.constructions[family].en !== legacy.familyCounts[family][split]) {
        throw new Error(`Unexpected construction distribution for ${split}/${family}.`);
      }
    }
    files[split] = `${records.join("\n")}\n`;
    splitCounts[split] = records.length;
  }

  return {
    files,
    manifest: {
      version: 1,
      source: { directory: "datasets/ai", seed: legacy.seed, sha256: sourceHashes },
      pairing: {
        source: "One pair per checked-in English source line, in the same split and order.",
        order: ["en", "ar"],
        heldOutRecordsExcluded: heldOut.length,
      },
      splitCounts,
      distributions,
      validation,
      sha256: { "train.jsonl": sha256(files.train), "validation.jsonl": sha256(files.validation) },
    },
  };
}
