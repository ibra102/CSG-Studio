# Bilingual adapter evaluation

See the [full held-out pipeline and technical report](FULL_EVALUATION.md) for the 150 English and 60 Arabic cohorts, Colab import, and per-family scoring. This page records the earlier matched CPU pilot.

## Adapter and local service

Both exports passed ZIP CRC, required-file, training-hash, and production inference compatibility checks. Both target `ricemonster/Text-to-CadQuery-Qwen2.5-1.5B` at `c681b5856f8356146c1481881925017884e2d530`. Each contains 392 tensors totaling 18,464,768 rank-16 LoRA parameters. Their tokenizer files match and their adapter weights differ. Both training manifests report that the held-out split was unused.

| Archive | SHA-256 | Checkpoint |
| --- | --- | --- |
| `csg_bilingual_adapter.zip` | `07333248b279655c2ef60bf26461e9219db13af66591335d3b8e14fd3082a1f3` | 450 |
| `csg_adapter.zip` | `76c3f90f5882b3b78a68b5c6361e3ba42cf94a247a88a14d9d94a9180395d308` | 225 |

The ignored `ai-service/local-adapter/` directory contains the bilingual adapter and is the existing Compose profile's default adapter mount. The ignored environment file selects it for native inference and points to the cached pinned base. With the model virtual environment active, run from the repository root:

```sh
set -a
. ai-service/.env.bilingual.local
set +a
PYTHONPATH=ai-service python -m uvicorn csg_inference.app:app --host 127.0.0.1 --port 8010 --workers 1
```

## Held-out cohort and scoring

The user-supplied `CSG_Studio_Arabic_Baseline_60.jsonl` contains Arabic versions of 60 designs from the repository's 150-row English test split. The recorded English instruction, reference output and scene match each selected English test row. Executable Arabic and English reference outputs also match. The selected prompts and exact executable scene/plan pairs were screened against bilingual training and validation data.

The comparison uses Arabic file lines 1, 5, 13, 35, 18, 36, 23, 27, 32, 9, 45 and 14 and their linked English rows. There are 12 prompts per language and adapter, including eight executable cases, two clarifications and two unsupported cases. Design families include primitive creation, translation, rotation, scaling an existing object, Boolean union, a hollow cylinder and a plate with two through-holes. The full 150 English and 60 Arabic cohorts were not used for this comparison. The Arabic source contains English-baseline successes, so the resulting accuracy rates should be interpreted within this sampling frame.

- The production loader and literal training prompt are used with greedy generation, the training EOS and padding IDs, left padding for batched evaluation, and a shared 320-token generation cap. All predictions pass through production strict JSON parsing and the TypeScript validator.
- Executable instruction accuracy requires headless CAD success and a matching final geometry fingerprint. The scorer compares winding-preserving world-space display triangles at 0.0001 mm precision, and CAD volume rounded to 0.000001 mm³. The primary visible comparison ignores selection and hidden tools, and the separate full-scene metric includes both. It also records bounds, volume, triangle counts, execution errors, and display-mesh edge pairing and signed volume. Fingerprints ignore generated object names and IDs. Equivalent surfaces with a different triangulation can fail this conservative test. The reference outputs are executed by the same validator and engine.
- Dialogue status, substantive accuracy and language are separate measures. The review checks whether clarification asks for the missing information, and whether unsupported responses identify the requested unsupported operation. A correct English reason on an Arabic prompt fails localization only.
- The quality runners each generate single requests, but can run concurrently. Their raw generation times are diagnostic. The offline quality pass applies a token cap without the API wall-clock timeout, allowing long plans to be scored for geometry separately from service latency. The compared singleton wall times use the actual FastAPI route in an in-process HTTP test client with one adapter process active at a time. Peak RSS is the Linux process high-water mark and includes shared mappings in each process.

## Reproduce

Use the [inference virtual environment](../../ai-service/README.md), Node 24+, and a cache containing the pinned base. Start with a fresh output directory.

```sh
export PYTHONPATH="$PWD/ai-service"
out=$(mktemp -d)
python benchmarks/adapters/evaluate.py bilingual \
  ~/Downloads/csg_bilingual_adapter.zip \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl "$out"
python benchmarks/adapters/evaluate.py english \
  ~/Downloads/csg_adapter.zip \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl "$out"
for adapter in bilingual english; do
  node benchmarks/adapters/score.mts "$out/${adapter}.jsonl" >"$out/${adapter}-scored.jsonl"
done
python benchmarks/adapters/summarize.py "$out" \
  --review benchmarks/adapters/dialogue-review.json --output /tmp/csg-adapter-report
```

Dialogue reviews apply to the recorded predictions. Review them again if regeneration differs. A pilot using batches of eight was slower on this CPU and is excluded from the comparison.

## Local runtime verification

The cached base weight file matched SHA-256 `a2930fb4d38a052af8be3a8563ce5712a11bdb409f3afc1af5f45ec27f5d1992`. The bilingual adapter started successfully with the existing CPU loader, and the FastAPI route returned HTTP 200 for the held-out English and Arabic 3 mm cube. Headless CAD replay produced 27 mm³ and bounds of −1.5 to 1.5 mm on each axis for both, matching the reference triangles. The repository passed all 30 TypeScript test entries and all 14 inference-service tests. The 24 held-out prompts in the comparison cohort also passed reference validation, including the 16 executable reference replays.

### Geometry spot checks

- The two-box union has an independent expected volume of `(22 + 13) × 17 × 24 = 14,280 mm³`. The bilingual adapter produced that volume from both languages. Both display meshes had all edges paired in opposite directions and bounds of `[-11,-8.5,-12]` to `[24,8.5,12]` mm.
- The faceted tube has an expected volume of `4 × sin(π/4) × (17² − 11²) × 46 = 21,858.084820 mm³`. The bilingual English plan matched its reference triangles and CAD volume. The bilingual Arabic plan used an outer radius of 8.5 mm instead of 17 mm. The 11 mm-radius cutter removed the whole solid. The engine correctly returned an empty result, so the output passed schema validation and CAD execution while failing geometric accuracy.
- The bilingual English two-hole plate matched the reference triangles and analytic volume of 20,850.529871 mm³. The Arabic plan used two 1.5 mm radii instead of the requested 3 mm, leaving 21,079.632468 mm³. Its mesh had paired oppositely directed edges and positive volume, but it represented the wrong holes.
- The bilingual Arabic rotation asked which axis to use even though the instruction supplied Z. The original English adapter's English translation response omitted the required `unit` on a translate command, so validation blocked it before execution.

## Comparative results

[Case-level CSV](cases.csv) · [Raw metrics](metrics.json) · [Artifact provenance and endpoint outputs](provenance.json) · [Dialogue review](dialogue-review.json)

| Adapter and input | Valid AIPlan | Correct status | CAD executed on executable requests | Visible geometry matched | Clarification content | Unsupported detected | Unsupported reason correct | Overall task accuracy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original, English | 11/12 | 11/12 | 7/8 | 7/8 | 2/2 | 2/2 | 2/2 | 11/12 |
| Bilingual, English | 12/12 | 12/12 | 8/8 | 8/8 | 2/2 | 2/2 | 2/2 | 12/12 |
| Original, Arabic | 9/12 | 7/12 | 4/8 | 1/8 | 1/2 | 1/2 | 0/2 | 2/12 |
| Bilingual, Arabic | 12/12 | 10/12 | 7/8 | 5/8 | 2/2 | 1/2 | 0/2 | 7/12 |

Overall task accuracy combines geometry matches for executable requests with substantive dialogue accuracy. Both adapters returned clarification status for both clarification requests in both languages. For Arabic dialogue, 4/4 bilingual replies and 2/4 original replies were localized. The full-scene matches equaled the visible-geometry matches on this cohort. Across all 48 predictions, every accepted executable plan replayed successfully (26/26), but only 21 matched the requested visible geometry. All 34 visible nonempty replay meshes had paired, oppositely directed edges and positive signed volume. Empty solids were recorded separately.

The bilingual adapter gained four correct Arabic geometries and one correct Arabic clarification on these 12 designs. It also gained one correct English geometry. Arabic unsupported detection tied at 1/2. Neither adapter gave a substantively correct reason on either Arabic unsupported case. In particular, the bilingual torus reply had the right status but a garbled reason, and its fillet reply asked for a diameter.

### CPU latency and memory

Both adapters used CPU bfloat16, four PyTorch threads, PyTorch 2.14.1 CPU, Transformers 4.57.6, and PEFT 0.22.0 on an Intel Core i5-1245U. Each singleton timing covers one measured request through the local FastAPI route. English ran first and Arabic second for each adapter.

| Adapter | English singleton | Arabic singleton | Peak model-process RSS |
| --- | ---: | ---: | ---: |
| Original | 25.55 s | 20.51 s | 3.48 GiB |
| Bilingual | 21.09 s | 22.20 s | 3.49 GiB |

The original adapter's Arabic smoke reply asked about color instead of creating geometry, so its shorter Arabic time is a different task outcome. The isolated times are single samples. The cohort generation times are diagnostic because part of the quality run overlapped the two processes and encountered paging. The original quality run resumed its last two cases from a preserved checkpoint of completed rows, and its reported RSS is the larger high-water mark of the two quality processes. No response hit the 320-token cap. The original adapter's Arabic two-hole plate response failed strict validation. The installed bilingual adapter also ran through Uvicorn on loopback and returned the same validated 3 mm Arabic cube in 18.72 s. The geometry engine, training data, and adapter weights were preserved.
