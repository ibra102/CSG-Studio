# English and Arabic CAD training dataset

This corpus adds Arabic instructions to the checked-in English training and validation examples. It provides direct Arabic supervision for the existing CAD QLoRA pipeline. The held-out split stays in [the English dataset](../ai) under its original source hash.

| Split | English | Arabic | Total | Executable per language | Clarify per language | Unsupported per language |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Train | 1,200 | 1,200 | 2,400 | 1,104 | 48 | 48 |
| Validation | 150 | 150 | 300 | 138 | 6 | 6 |

[Training JSONL](train.jsonl) · [Validation JSONL](validation.jsonl) · [Manifest](manifest.json) · [Arabic examples for manual review](arabic-examples.md)

## Record format and pairing

Each UTF-8 line uses the existing `instruction`, `scene`, and `output` fields. Records alternate English, then Arabic, in the original order within each split. For source line `n` (one-based), the paired output lines are `2n−1` and `2n`. The English line is copied byte-for-byte. Pair position supplies the language and correspondence without adding fields to the original training format.

An Arabic record uses the identical scene, including names, IDs, selection, and replay history. For executable requests the `output` object is identical, including command order, operand order, numeric inputs, and references. Arabic text appears in `instruction` and, for dialogue-only examples, in the existing `question` or `reason` field. JSON property names, enum values, and statuses use the existing `AIPlan` schema.

## Pipeline audit and implementation

The [English generator](../../scripts/ai/dataset.ts) fills stratified recipe quotas and executes each proposed plan against the headless CAD service before accepting it. It checks output dimensions and volume against recipe calculations and groups designs across all three splits. The [construction recipes](../../scripts/ai/recipes.ts) cover six primitives, transforms, ordered Booleans, existing-scene edits, analytic through-holes, a plate with multiple bores, a raised mount, and two dialogue families.

The [bilingual generator](../../scripts/ai/bilingual.ts) reads the checked-in files by their pinned SHA-256 values. The original rows and split boundaries supply the dataset membership. Arabic geometric templates pull parameters from the structured executable plan and use source wording to preserve distinctions such as a specified diameter versus radius, explicit bore coordinates versus symmetric spacing, and a raised pad's rise versus its full height. The cutter extensions used internally by the English recipes remain in the identical plan. Clarification and unsupported templates use the exact original labels and recognized prompt shapes. [Arabic templates](../../scripts/ai/arabic-templates.ts)

Styling cycles deterministically through Modern Standard Arabic and common Palestinian Arabic phrasing, Western and Arabic-Indic digits, Arabic and mixed notation, and two wording variants. Palestinian examples use expressions such as `بدي`, `خلّي`, `لفّ`, `خرّم`, and `قدّيش`. In Arabic notation, `س`, `ص`, and `ع` correspond to `X`, `Y`, and `Z`. In mixed notation the prompts use Latin axes, `mm`, and `deg`. A negative sign and decimal precision carry through in either numeral system. Existing model names such as `«Mounting block»` retain the literal scene name.

| Arabic style | Train | Validation |
| --- | ---: | ---: |
| Modern Standard Arabic | 600 | 75 |
| Palestinian Arabic | 600 | 75 |
| Western numerals | 600 | 76 |
| Arabic-Indic numerals | 600 | 74 |
| Arabic notation | 600 | 76 |
| Mixed Arabic–English notation | 600 | 74 |

[The manifest](manifest.json) records all 19 construction families, status and style distributions, source and output hashes, and verification totals.

## Reproduction and validation

From the repository root with Node 24 or later, regenerate in place or write to a separate output directory.

```sh
npm run dataset:generate:bilingual
npm run dataset:generate:bilingual -- --out-dir /tmp/csg-ai-bilingual
npm test
npm run build
npm run lint
```

Generation verifies all 2,700 labels with the [actual AIPlan validator](../../src/ai/plan.ts). The [headless executor](../../src/ai/execute.ts) runs each language record independently for all 1,242 executable pairs. The 2,484 executable runs produce identical paired scenes and aliases. The executor also checks the pass-through responses for 108 localized clarification or unsupported labels. Additional checks cover exact scene and plan equality, explicit numeric values, literal existing object names, recipe counts, and normalized instruction uniqueness.

The generator screens the 150 held-out rows for normalized prompt matches and exact executable plans with the same scene replay. It inherits the original corpus's geometry-based split assignment. The benchmark-only source rows do not contribute Arabic examples, and no bilingual test file is emitted. The original source files remain byte-for-byte identical to their pinned hashes.

The [regression tests](../../scripts/ai/tests/bilingual.test.ts) regenerate the corpus, compare the delivered files byte-for-byte, check signed decimal factors and base anchoring in mixed notation, check cutter location and operand order, and check the localized text-response schema. The examples file is provided for manual language review. This work covers dataset preparation and headless label validation. The existing trained adapter and held-out evaluation artifacts are outside the generation path.

The dataset artifacts reproduced on Node 26.15.1. All 27 root test entries passed, and the TypeScript/Vite build and lint checks passed. The separate backend auth integration test also passed against a disposable MySQL database. All 19 review excerpts match their referenced rows.
