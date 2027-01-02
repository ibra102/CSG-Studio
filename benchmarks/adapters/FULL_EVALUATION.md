# Full held-out CAD evaluation

The pipeline covers all **150 original English test requests and 60 Arabic benchmark requests**. It uses a read-only, hash-pinned cohort and the production AIPlan parser, TypeScript validator and CAD executor. It exports a label-free generation bundle for Colab and scores the returned raw text locally. The existing [matched 12-design CPU study](README.md) remains a separate result.

## What was run

Both original-adapter Colab archives were imported and all **210 actual predictions** were rescored on the current TypeScript CAD engine. The historical English run used batch size 4 and the Arabic run used batch size 2. They are tagged as historical, and the tool does not treat them as a matched adapter comparison. The bilingual training archive contains validation predictions, so those rows were excluded. A fresh full bilingual run is pending. The full two-adapter import path was exercised with **420 deterministic reference-plan fixtures** to verify coverage and scoring, independently of model quality.

| Original adapter, historical Colab | English | Arabic |
| --- | ---: | ---: |
| Valid AIPlan | 150/150 | 45/60 |
| Correct status | 150/150 | 41/60 |
| CAD success on expected executable cases | 138/138 | 37/48 |
| CAD success among emitted executable plans | 138/138 | 40/40 |
| Visible geometry match | 127/138 | 18/48 |
| Correct clarification content | 6/6 | 0/6 |
| Unsupported request detected | 6/6 | 2/6 |
| Correct unsupported reason | 6/6 | 1/6 |
| Semantic correctness across all requests | 139/150 | 19/60 |

Three Arabic responses executed geometry on requests whose references called for clarification or an unsupported response. The emitted-plan execution rate includes those three, whereas the expected-executable rate excludes them. An HTTP or CAD success is insufficient to establish that the request was fulfilled. English example `en-022` executed a sphere with radius 10 mm where the reference radius was 11 mm. Nine of the eleven English geometry mismatches were raised mounts, often involving pad offset or cutter dimensions.

Some Arabic family results were cube 3/3, existing-object edits 6/8, cylinders 0/3, raised mounts 0/4, and plates with holes 0/4. The [metrics by language and family](full-results/historical-metrics.json) include all observed families, denominators, and counts of overlapping failure tags. The [210 scored cases](full-results/historical-cases.jsonl) retain the raw reply, CAD outcomes, replay geometry, and diagnostic evidence for each row. The [historical dialogue review](full-results/historical-dialogue-review.jsonl) records the four manual decisions needed beyond exact reference replies or status failures.

## Palestinian radius terminology

The [read-only lexical audit](full-results/radius-coverage.json) normalizes Unicode, removes diacritics and tatweel, and counts records matching `نصف قطر` or `نص قطر`. It accepts common attached conjunctions, prepositions, articles and possessive endings, so forms such as `ونصف قطرها` count. Counts represent prompt mentions, and a prompt can also contain a separate diameter expression. The two normalized held-out collision checks found zero overlaps against train and validation in instruction text and exact executable scene/plan pairs. Those checks do not establish geometric independence for near duplicates.

| Source | Arabic records | Formal `نصف قطر` | Palestinian `نص قطر` |
| --- | ---: | ---: | ---: |
| Arabic train | 1,200 | 405 | 0 |
| Arabic validation | 150 | 53 | 0 |
| Held-out Arabic benchmark | 60 | 13 | 5 |

Of 600 Palestinian-register training prompts, 218 contain the formal radius wording and none contain the audited Palestinian alternative. The corpus therefore covers the radius concept in Palestinian-style sentences but omits this specific lexical form. In the earlier matched CPU pilot, the bilingual adapter halved the stated radius in both tested `نص قطر` prompts. This is consistent with a coverage gap, but the two prompts do not establish causality. The audit covers the named variants and does not characterize all ways to express radius in Arabic.

## Reproduce the full matched comparison

The [ready-to-run Colab notebook and upload bundle](colab/README.md) automate the generation and Drive checkpoint steps below.

Use Node 24+ and install the inference service's [lightweight HTTP dependencies](../../ai-service/requirements.txt) locally. Torch and model weights are needed only where generation takes place. Run the commands from the repository root.

```sh
export PYTHONPATH="$PWD/ai-service"
python benchmarks/adapters/full.py prepare \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl /tmp/csg-full-bundle
```

The default profile is CUDA float16, NF4 with double quantization, greedy singleton decoding, the pinned tokenizer and prompt, and at most 512 generated tokens. To use CPU instead, prepare a separate bundle with `--device cpu --precision bfloat16 --loading standard`. Both adapters must use the same bundle. The runtime sidecars must agree on device and package versions. Scoring checks the base revision, settings, adapter weight hashes, cohort and prediction hashes, stable IDs and prompt hashes. It rejects a missing, duplicated, transplanted or wrongly paired prediction. The original test and benchmark files are never rewritten.

In Google Colab, keep a copy of the repository code, the extracted adapters and the Python model dependencies from [the service requirements](../../ai-service/requirements-model.txt). Install bitsandbytes for the NF4 profile. Transfer only `manifest.json` and `requests.jsonl` from the bundle, leaving `cases.jsonl` and its labels local. Run both adapters on the same runtime class.

```sh
export PYTHONPATH="$PWD/ai-service"
python benchmarks/adapters/full.py generate /content/eval-input english \
  /content/english-adapter /content/original-eval --allow-download
python benchmarks/adapters/full.py generate /content/eval-input bilingual \
  /content/bilingual-adapter /content/bilingual-eval --allow-download
```

Each run writes one raw response or generation error per case and a provenance sidecar. For an interrupted Colab session, preserve the run directory and use `--resume` with the same inputs and settings. Resume validates the already written prefix. Copy both output directories back locally and score:

```sh
python benchmarks/adapters/full.py score /tmp/csg-full-bundle /tmp/csg-full-scored \
  /path/to/original-eval /path/to/bilingual-eval
```

For the old notebook exports, use `legacy-import /tmp/csg-full-bundle en ~/Downloads/csg_test_results.zip /tmp/csg-original-en` and `legacy-import /tmp/csg-full-bundle ar ~/Downloads/csg_arabic_baseline_results.zip /tmp/csg-original-ar`, then score those two directories with the same command. The importer uses raw predictions and verifies their historical identities and aligned labels. To reproduce the reviewed results, pass `--review benchmarks/adapters/full-results/historical-dialogue-review.jsonl` at scoring.

## How results are scored

- **Schema validity** applies strict JSON parsing, rejects repeated keys and nonfinite numbers, and validates the parsed object against the supplied scene with the existing TypeScript validator. The importer disregards any notebook-supplied validity or scoring flags.
- **Execution success** runs the executable plan through the actual headless TypeScript service. It reports both the fraction of requests expected to execute and the fraction of valid executable plans that ran.
- **Geometry** compares reference and predicted replay meshes using the pilot's winding-preserving visible mesh fingerprint, with coordinate quantization at 0.0001 mm. The report also preserves bounds, volume, triangle counts, topology signals and full-scene matches. The check is conservative about alternative triangulations.
- **Semantic correctness** uses geometry for executable tasks and checks explicit transform parameters for standalone translation, rotation, scaling and existing-object edit cases. Exact valid dialogue responses pass automatically. A different reply with the right status goes to a review queue, where a reviewer checks the missing parameter or unsupported operation. Status-mismatched dialogue fails. Fill the queue's case IDs and response hashes into a JSONL file with `correct` and a nonblank `reason`, then rescore with `--review`. Pending rows are counted explicitly.
- **Failure classification** records evidence per case for numerical interpretation, possible radius–diameter confusion, axis, primitive, transformations, Boolean operations, object references, clarification and unsupported operations. Tags can overlap. Structural evidence is based on aligned command positions and resolved alias declarations. A factor-of-two radius difference is flagged as possible confusion, rather than as proof of the model's interpretation. Syntax, schema, execution and unclassified failures are also tracked.

The scored JSONL and grouped metrics are suitable for further analysis. Historical archives use different batch settings and evaluation hardware from the earlier CPU pilot, so their results remain separate. There is no new training, and held-out labels are only used by the local scorer.

## Verification

All five pipeline tests passed. They cover malformed commands, diagnostic tags, a 420-row end-to-end fixture replay, incompatible runtime rejection, incomplete-run and prompt-hash rejection, and resuming an interrupted prediction export. All 30 repository test entries and all 14 inference-service tests passed as well. The adapter archives and the held-out sources matched their recorded SHA-256 hashes.

```sh
PYTHONPATH=ai-service CSG_EVAL_ARABIC="$HOME/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl" \
  python -m unittest discover -s benchmarks/adapters -p test_full.py -v
```

The [cohort manifest](full-results/cohort-manifest.json) records the expected source hashes, row counts, generation profile and overlap audit.
