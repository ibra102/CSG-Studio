import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createAIScene } from "../../../src/ai/execute.ts";
import { arabicStyle, renderArabic } from "../arabic-templates.ts";
import { bilingualDirectory, bilingualSplits, generateBilingualDataset, sourceDirectory } from "../bilingual.ts";
import type { Example } from "../recipes.ts";

test("reproduces every checked-in pair and executes both languages without changing the English corpus", () => {
  const { files, manifest } = generateBilingualDataset();
  const checkedInManifest = JSON.parse(readFileSync(new URL("manifest.json", bilingualDirectory), "utf8"));
  assert.deepEqual(manifest, checkedInManifest);
  assert.deepEqual(manifest.splitCounts, { train: 2400, validation: 300 });
  assert.deepEqual(manifest.validation, {
    labelsValidated: 2700,
    executedRecords: 2484,
    matchingExecutablePairs: 1242,
    localizedTextResponses: 108,
  });
  assert.equal(manifest.pairing.heldOutRecordsExcluded, 150);
  assert.ok(!existsSync(new URL("test.jsonl", bilingualDirectory)));

  for (const split of bilingualSplits) {
    const checkedIn = readFileSync(new URL(`${split}.jsonl`, bilingualDirectory), "utf8");
    assert.equal(files[split], checkedIn);
    const originalLines = readFileSync(new URL(`${split}.jsonl`, sourceDirectory), "utf8").trimEnd().split("\n");
    const bilingualLines = checkedIn.trimEnd().split("\n");
    assert.deepEqual(bilingualLines.filter((_, index) => index % 2 === 0), originalLines);
    assert.deepEqual(Object.values(manifest.distributions[split].planStatuses.en),
      Object.values(manifest.distributions[split].planStatuses.ar));
    for (const counts of Object.values(manifest.distributions[split].arabic)) {
      assert.equal(Object.values(counts).reduce((total, count) => total + count, 0), originalLines.length);
      assert.ok(Object.values(counts).every(count => count > 0));
    }
  }
});

test("Arabic-Indic mixed notation preserves signed decimals, axis order, base anchor and an exact scene name", () => {
  const scene = createAIScene([{
    type: "create", unit: "mm", primitive: { kind: "cube", size: 10 }, name: "Mounting block",
  }]);
  const source: Example = {
    instruction: "Resize the existing Mounting block from its base by factors (-2.75, 0.5, 1.25) along X, Y, Z respectively.",
    scene,
    output: { status: "ok", steps: [{ type: "scale", id: "object-1", factors: [-2.75, 0.5, 1.25], anchor: "base" }] },
  };
  const result = renderArabic(source, arabicStyle(7));
  assert.equal(result.family, "existingObject");
  assert.match(result.example.instruction, /«Mounting block»/);
  assert.match(result.example.instruction, /قاعدته/);
  assert.match(result.example.instruction, /X = -٢٫٧٥، Y = ٠٫٥، Z = ١٫٢٥/u);
  assert.deepEqual(result.example.scene, source.scene);
  assert.deepEqual(result.example.output, source.output);
});

test("Arabic hole and subtraction templates retain the ordered cutter location and operands", () => {
  const source: Example = {
    instruction: "Build a block 36 mm wide, 23 mm tall and 30 mm deep and drill a 12 mm diameter through-hole at X = -4 mm and Z = 0. Use an eight-segment drill along Y.",
    scene: { objects: [], replay: [], selection: [] },
    output: { status: "ok", steps: [
      { type: "create", unit: "mm", primitive: { kind: "cuboid", width: 36, height: 23, depth: 30 }, as: "stock" },
      { type: "create", unit: "mm", primitive: { kind: "cylinder", radius: 6, height: 29, segments: 8 }, as: "drill" },
      { type: "translate", id: "$drill", offset: [-4, 0, 0], unit: "mm" },
      { type: "boolean", operation: "difference", a: "$stock", b: "$drill", as: "result" },
    ] },
  };
  const result = renderArabic(source, arabicStyle(2));
  assert.equal(result.family, "drilledBlock");
  assert.match(result.example.instruction, /قطره ١٢ مم عند س = -٤ مم وع = ٠ مم، بقاطع أسطواني على المحور ص/);
  assert.deepEqual(result.example.output, source.output);

  const difference: Example = {
    ...source,
    instruction: "Make two boxes, each 36 mm wide, 23 mm tall and 30 mm deep. Leave the first centered at the origin and move the second 8 mm in +X. Cut the second box from the first.",
    output: { status: "ok", steps: [
      { type: "create", unit: "mm", primitive: { kind: "cuboid", width: 36, height: 23, depth: 30 }, as: "stock" },
      { type: "create", unit: "mm", primitive: { kind: "cuboid", width: 36, height: 23, depth: 30 }, as: "second" },
      { type: "translate", id: "$second", offset: [8, 0, 0], unit: "mm" },
      { type: "boolean", operation: "difference", a: "$stock", b: "$second", as: "result" },
    ] },
  };
  const cut = renderArabic(difference, arabicStyle(4));
  assert.equal(cut.family, "difference");
  assert.match(cut.example.instruction, /الثاني 8 mm في الاتجاه الموجب للمحور X/);
  assert.match(cut.example.instruction, /اطرح الصندوق الثاني من الأول/);
  assert.deepEqual(cut.example.output, difference.output);
});

test("localized text responses keep JSON fields and do not produce CAD steps", () => {
  const scene = { objects: [], replay: [], selection: [] };
  const clarification = renderArabic({
    instruction: "Add a box 20 mm wide and 23 mm high.",
    scene,
    output: { status: "clarify", question: "How deep should the box be in millimeters?" },
  }, arabicStyle(0)).example;
  assert.deepEqual(clarification.output, { status: "clarify", question: "ما العمق المطلوب للصندوق بالمليمتر؟" });
  assert.match(clarification.instruction, /20 مم.+23 مم/);

  const refusal = renderArabic({
    instruction: "Build a 76 mm cube and export the result as STEP.",
    scene,
    output: { status: "unsupported", reason: "This CAD plan interface has no STEP export operation." },
  }, arabicStyle(3)).example;
  assert.deepEqual(refusal.output, { status: "unsupported", reason: "واجهة أوامر التصميم هاي ما بتدعم التصدير بصيغة STEP." });
  assert.match(refusal.instruction, /٧٦ مم.+STEP/);
});
