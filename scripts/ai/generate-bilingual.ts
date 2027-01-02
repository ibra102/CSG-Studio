import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bilingualDirectory, bilingualSplits, generateBilingualDataset, sourceDirectory } from "./bilingual.ts";

const { values } = parseArgs({ options: { "out-dir": { type: "string" } } });
const output = values["out-dir"] ? resolve(values["out-dir"]) : fileURLToPath(bilingualDirectory);
const source = realpathSync(sourceDirectory);
function isSourceTree(path: string): boolean {
  const fromSource = relative(source, path);
  return fromSource === "" || (!isAbsolute(fromSource) && fromSource !== ".." && !fromSource.startsWith(`..${sep}`));
}
let ancestor = output;
while (!existsSync(ancestor)) ancestor = dirname(ancestor);
const destination = resolve(realpathSync(ancestor), relative(ancestor, output));
if (isSourceTree(output) || isSourceTree(destination)) {
  throw new Error("Choose an output directory outside the original English dataset.");
}
const { files, manifest } = generateBilingualDataset();
mkdirSync(output, { recursive: true });
if (isSourceTree(realpathSync(output))) throw new Error("Choose an output directory outside the original English dataset.");
const staging = mkdtempSync(join(output, ".bilingual-"));
try {
  const names = [...bilingualSplits.map(split => `${split}.jsonl`), "manifest.json"];
  for (const split of bilingualSplits) writeFileSync(join(staging, `${split}.jsonl`), files[split]);
  writeFileSync(join(staging, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const name of names) renameSync(join(staging, name), join(output, name));
} finally {
  rmSync(staging, { recursive: true });
}
console.log(JSON.stringify({ output, splitCounts: manifest.splitCounts, validation: manifest.validation }, null, 2));
