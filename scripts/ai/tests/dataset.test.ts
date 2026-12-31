import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { executeAIPlan } from "../../../src/ai/execute.ts";
import { validateAIPlan } from "../../../src/ai/plan.ts";
import { generateDataset, geometryKey, normalizeInstruction, splits } from "../dataset.ts";
import { recipes } from "../recipes.ts";
import type { Example } from "../recipes.ts";

const perFamily = { train: 2, validation: 1, test: 1 };

test("dataset generation is seeded, stratified and leak-free", () => {
  const dataset = generateDataset({ seed: 123, perFamily });
  assert.deepEqual(generateDataset({ seed: 123, perFamily }), dataset);
  assert.notDeepEqual(generateDataset({ seed: 124, perFamily }).examples, dataset.examples);
  assert.equal(dataset.manifest.verifiedExecutions, (Object.keys(recipes).length - 2) * 4);
  assert.equal(dataset.manifest.verifiedBoundingBoxes, dataset.manifest.verifiedExecutions);
  assert.equal(dataset.manifest.verifiedVolumes, dataset.manifest.verifiedExecutions);

  const prompts = new Set<string>();
  const designs = new Set<string>();
  for (const split of splits) {
    const examples = dataset.examples[split];
    assert.equal(examples.length, Object.keys(recipes).length * perFamily[split]);
    assert.equal(examples.filter(example => example.output.status === "clarify").length, perFamily[split]);
    assert.equal(examples.filter(example => example.output.status === "unsupported").length, perFamily[split]);
    assert.ok(examples.some(example => example.scene.objects.length > 0 && example.output.status === "ok"));
    const primitives = new Set<string>();
    const operations = new Set<string>();
    for (const { instruction, scene, output } of examples) {
      const prompt = normalizeInstruction(instruction);
      assert.ok(!prompts.has(prompt), prompt);
      prompts.add(prompt);
      if (output.status !== "ok") continue;

      for (const step of output.steps) {
        if (step.type === "create") primitives.add(step.primitive.kind);
        if (step.type === "boolean") operations.add(step.operation);
      }
      const result = executeAIPlan(output, scene);
      assert.ok(result.ok && result.status === "executed", instruction);
      const firstStep = output.steps[0];
      const target = result.aliases.result ?? ("id" in firstStep ? firstStep.id : undefined);
      const solid = result.scene.objects.find(object => object.id === target);
      assert.ok(solid?.preview.kind === "ready");
      const key = geometryKey(solid.preview.bounds, solid.volume);
      assert.ok(!designs.has(key), instruction);
      designs.add(key);
    }
    assert.deepEqual([...primitives].sort(), ["cone", "cube", "cuboid", "cylinder", "pyramid", "sphere"]);
    assert.deepEqual([...operations].sort(), ["difference", "intersection", "union"]);
  }
});

test("reserves normalized external benchmark prompts and reports exclusions", () => {
  const first = generateDataset({ seed: 9, perFamily });
  const example = first.examples.train.find(({ output }) =>
    output.status === "ok" && output.steps.length === 1 &&
    output.steps[0].type === "create" && output.steps[0].primitive.kind === "cube");
  assert.ok(example);
  const prompt = normalizeInstruction(example.instruction);
  const filtered = generateDataset({ seed: 9, perFamily, excludePrompts: [`  ${prompt.toUpperCase()}! `] });
  assert.ok((filtered.manifest.rejectionsByReason["benchmark-prompt"] ?? 0) > 0);
  assert.ok(splits.every(split => filtered.examples[split].every(item => normalizeInstruction(item.instruction) !== prompt)));
  assert.equal(geometryKey({ min: [1, 2, 3], max: [6, 8, 10] }, 50),
    geometryKey({ min: [-5, -3, -10], max: [2, 2, -4] }, 50));
});

test("the checked-in JSONL corpus has the requested splits and strictly valid labels", () => {
  const counts = { train: 1200, validation: 150, test: 150 };
  const instructions = new Set<string>();
  for (const split of splits) {
    const path = new URL(`../../../datasets/ai/${split}.jsonl`, import.meta.url);
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    assert.equal(lines.length, counts[split]);
    for (const line of lines) {
      const example = JSON.parse(line) as Example;
      assert.deepEqual(Object.keys(example), ["instruction", "scene", "output"]);
      const prompt = normalizeInstruction(example.instruction);
      assert.ok(prompt && !instructions.has(prompt));
      instructions.add(prompt);
      validateAIPlan(example.output, example.scene);
    }
  }
});
