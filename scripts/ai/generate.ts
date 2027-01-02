import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { defaultSeed, generateDataset, splits } from "./dataset.ts";

const { values } = parseArgs({
  options: {
    seed: { type: "string", default: String(defaultSeed) },
    "out-dir": { type: "string", default: "datasets/ai" },
    "exclude-prompts": { type: "string" },
  },
});
const seed = /^\d+$/.test(values.seed) ? Number(values.seed) : NaN;
const excludePrompts = values["exclude-prompts"]
  ? readFileSync(values["exclude-prompts"], "utf8").split(/\r?\n/).filter(line => line.trim())
  : [];
const { examples, manifest } = generateDataset({ seed, excludePrompts });
const output = resolve(values["out-dir"]);
mkdirSync(output, { recursive: true });

for (const split of splits) {
  const lines = examples[split].map(example => JSON.stringify(example));
  writeFileSync(resolve(output, `${split}.jsonl`), `${lines.join("\n")}\n`);
}
writeFileSync(resolve(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({
  seed: manifest.seed, output, splitCounts: manifest.splitCounts, verifiedExecutions: manifest.verifiedExecutions,
  rejectedCount: manifest.rejectedCount, rejectionsByReason: manifest.rejectionsByReason,
}, null, 2));
