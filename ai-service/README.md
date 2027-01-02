# CSG Studio AI inference service

The optional FastAPI process turns a natural-language instruction and current CAD scene into an AIPlan. One model and one PEFT adapter are loaded per process. The default device is CPU, and the default loading strategy uses standard PyTorch. English and Arabic go directly into the saved training tokenizer. Language quality depends on the selected adapter.

## Training protocol and execution boundary

Both local training notebooks, `CSG_Studio_QLoRA_Training.ipynb` and `CSG_Studio_Bilingual_QLoRA_Training.ipynb`, define the same protocol and template. The original English `csg_adapter.zip` independently records them in `csg_training_metadata.json` along with the immutable base model revision and special tokens. The service checks these values at startup and uses the tokenizer exported alongside the adapter. The base is [ricemonster/Text-to-CadQuery-Qwen2.5-1.5B at c681b5856f8356146c1481881925017884e2d530](https://huggingface.co/ricemonster/Text-to-CadQuery-Qwen2.5-1.5B/tree/c681b5856f8356146c1481881925017884e2d530).

[protocol.py](csg_inference/protocol.py) preserves the literal prompt, compact scene JSON with original key order and unescaped Unicode, stripped instruction, and response marker. Generation uses the notebook's greedy evaluation settings with no automatic special tokens, EOS 151645, PAD 151643 and up to 512 new tokens. Only continuation tokens are decoded. The service rejects prompts of 1,024 tokens or more to keep input within the notebook's example window. The output allowance is independent, as in notebook evaluation.

The Python process parses exactly one JSON object and rejects duplicate keys, nonfinite numbers and invalid Unicode. It passes the plan and scene object IDs as JSON to a fixed Node command. That command invokes the existing [TypeScript AIPlan validator](../src/ai/plan.ts), which checks the complete output schema, values, aliases and references. The generated text is data throughout. Geometry runs only when a TypeScript caller deliberately passes the plan and its scene to [`executeAIPlan`](../src/ai/execute.ts). That executor revalidates the plan, reconstructs the scene from confirmed CAD commands, checks that it matches the supplied snapshot and calls the custom CSG engine.

Design Chat sends the original instruction and the current acknowledged CAD scene to the authenticated Express `/api/chat` endpoint. Express forwards the request to this service on the private network. The React client validates the returned plan with the original scene before showing it. Confirmed plans run in the CAD worker against the matching scene revision. The [integration report](../DESIGN_CHAT_INTEGRATION.md) covers the transaction and browser tests.

## Run locally

Use Node.js 24 or newer with native TypeScript stripping and Python 3.12 or 3.13. Extract the trusted adapter into a local directory. The training export supplies `adapter_config.json`, `adapter_model.safetensors`, `csg_training_metadata.json`, and the tokenizer files. Use the original training export for each adapter so the metadata and tokenizer checks apply. Keep private artifacts outside the repository.

Run from the repository root.

```sh
python3 -m venv ai-service/.venv
. ai-service/.venv/bin/activate
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.14.1
python -m pip install -r ai-service/requirements.txt -r ai-service/requirements-model.txt
export PYTHONPATH="$PWD/ai-service"
export CSG_AI_ADAPTER_PATH=/absolute/path/to/extracted-adapter
# Enable for the first start if the exact base revision is absent from the Hugging Face cache
export CSG_AI_ALLOW_DOWNLOAD=true
python -m uvicorn csg_inference.app:app --host 127.0.0.1 --port 8010 --workers 1
```

Use `CSG_AI_ALLOW_DOWNLOAD=false` once the revision is cached. `HF_HOME` sets the cache directory. The base requires about 3.09 GB on disk. For CUDA, replace the CPU wheel installation with a compatible PyTorch CUDA wheel. For example, use the index `https://download.pytorch.org/whl/cu130` with a driver that supports CUDA 13.0, then set `CSG_AI_DEVICE=cuda`. Install `bitsandbytes==0.51.0` only when using one of the optional CUDA quantization strategies. See [PyTorch's versioned installation commands](https://pytorch.org/get-started/previous-versions/) and the [Transformers bitsandbytes documentation](https://huggingface.co/docs/transformers/v4.57.3/quantization/bitsandbytes).

Switch adapter languages by changing `CSG_AI_ADAPTER_PATH` and restarting the process. Plan format and HTTP behavior are identical. See the [bilingual adapter evaluation](../benchmarks/adapters/README.md) for the local bilingual setup and comparison.

| Setting | Default | Behavior |
| --- | --- | --- |
| `CSG_AI_ADAPTER_PATH` | unset | Required path to an extracted local adapter directory |
| `CSG_AI_DEVICE` | `cpu` | `cpu`, `cuda`, or `auto` (CUDA when detected, CPU otherwise) |
| `CSG_AI_PRECISION` | `auto` | `float32` on CPU, `float16` on CUDA by default. CPU also accepts `bfloat16`. CUDA accepts all three if supported |
| `CSG_AI_LOADING` | `standard` | `standard`, `4bit` (NF4 with double quantization), or `8bit`. Quantized modes require CUDA and bitsandbytes |
| `CSG_AI_ALLOW_DOWNLOAD` | `false` | Allow Hugging Face to fetch the pinned base revision |
| `CSG_AI_CPU_THREADS` | `4` | PyTorch CPU thread count |
| `CSG_AI_TIMEOUT_SECONDS` | `120` | Wall-clock deadline for generation and plan validation |
| `CSG_AI_VALIDATOR_TIMEOUT_SECONDS` | `5` | Per-call Node validator deadline within the overall timeout |
| `CSG_AI_MAX_NEW_TOKENS` | `512` | Generation cap from 1 through 512 |
| `CSG_AI_NODE` | `node` | Node executable on the host |

One active request per process keeps model memory predictable. Other requests receive `model_busy` and can retry. Generation checks cancellation at token boundaries. A timed-out request holds the slot until in-flight native work exits. Run one Uvicorn worker per intended model copy. This API is designed for loopback or a trusted internal caller. It has no built-in authentication.

## API contract

```sh
curl -fsS http://127.0.0.1:8010/health/live
curl -fsS http://127.0.0.1:8010/health/ready
curl -fsS http://127.0.0.1:8010/v1/plan \
  -H 'Content-Type: application/json' \
  -d '{"instruction":"أنشئ مكعبًا بطول ضلع ٢٠ مم.","scene":{"objects":[],"selection":[],"replay":[]}}'
```

`POST /v1/plan` accepts exactly `instruction` and `scene`. Supply the complete TypeScript `AIScene`, including the confirmed replay. The service checks scene array structure, unique object IDs and selection references so it can preserve the original JSON prompt layout. It caps the serialized prompt at 128 KiB before tokenization.

HTTP 200 returns the AIPlan object directly, with `status: "ok"` and `steps`, `status: "clarify"` and `question`, or `status: "unsupported"` and `reason`. The last two represent valid plans. This is an example executable plan.

```json
{"status":"ok","steps":[{"type":"create","unit":"mm","primitive":{"kind":"cube","size":20}}]}
```

Errors from the planning endpoint use `{"error":{"code":"…","message":"…"}}`.

| HTTP | Error codes |
| --- | --- |
| 422 | `invalid_request`, `prompt_too_long` |
| 502 | `invalid_model_output` |
| 503 | `model_loading`, `model_load_failed`, `model_busy`, `validator_unavailable`, `generation_failed` |
| 504 | `generation_timeout` |

`GET /health/live` returns `{"status":"alive"}`. `GET /health/ready` returns `{"status":"ready"}` once the model and the validator have initialized. During startup or after failure it returns HTTP 503 with `status` and `code`. Server logs show startup failures. FastAPI publishes interactive request documentation at `/docs`.

## Optional Docker Compose

The base Compose workflow works independently of this service. The CPU image is built and the adapter is mounted read-only when the AI profile is started. The base weight cache lives in the `ai-model-cache` volume. The Dockerfile does not copy model weights.

```sh
export CSG_AI_ADAPTER_PATH=/absolute/path/to/extracted-adapter
export CSG_AI_ALLOW_DOWNLOAD=true
docker compose -f compose.yaml -f compose.ai.yaml --profile ai up --build
```

The adapter files must be readable by the container user (UID 10001). On an SELinux host, use a dedicated adapter directory and add `-f ai-service/compose.selinux.yaml` before `--profile ai` to label the bind mount for the container. Port 8010 is internal to the Compose network. The browser uses the usual editor URL and the authenticated Express proxy. For a host-side benchmark, run the service natively on loopback with the commands above. For CUDA on a compatible host with NVIDIA Container Toolkit and Compose 2.30+, set `CSG_AI_DEVICE=cuda` and `CSG_AI_TORCH_INDEX=https://download.pytorch.org/whl/cu130` and add `-f ai-service/compose.cuda.yaml` before `--profile ai`. For quantized CUDA set `CSG_AI_INSTALL_BITSANDBYTES=true` at build time and choose the corresponding loading strategy. [Compose profiles](https://docs.docker.com/compose/how-tos/profiles/) · [Compose GPU support](https://docs.docker.com/compose/how-tos/gpu-support/)

## Test with mocks

From the repository root, using a clean virtual environment with Node.js on PATH:

```sh
python -m pip install -r ai-service/requirements-test.txt
PYTHONPATH=ai-service python -m unittest discover -s ai-service/tests -v
npm test
npm run build
```

The mock suite uses the real FastAPI app, TypeScript validator and a headless CAD replay assertion. It checks exact English and Arabic prompts, the generation protocol, adapter selection, input and output rejection, readiness, load-once behavior, request deadlines and slot recovery. It does not install model weights or require a GPU.

## Benchmark latency, memory and quality

Run each adapter and device combination with the same token cap, fixtures, host and thread count. Record the CPU/GPU model, PyTorch build, precision, loading mode, and cache state.

1. With weights already cached and downloads disabled, time from process launch to the first successful readiness probe for model startup. Record the first request separately with `--warmup 0 --limit 1`.
2. Run a warm sequential pass with two warmups and a fixed corpus. The harness reports HTTP outcomes, nearest-rank p50 and p95 wall latency, status matches and exact steps. Run more than 20 cases per language for a meaningful p95.
3. On Linux, start Uvicorn under `/usr/bin/time -v -o /tmp/csg-ai-memory.txt` and shut it down normally after the run to record maximum resident set size. To distinguish phases, sample the Uvicorn PID's `VmHWM` and `VmRSS` in `/proc/<pid>/status` after readiness and after the pass. For CUDA, record a baseline and poll `nvidia-smi --query-compute-apps=pid,used_gpu_memory --format=csv -lms 100` during startup and generation. Report the maximum GPU sample for that PID as a sampled peak.
4. For English, use the existing held-out JSONL read-only. For Arabic, prepare a separate, held-out reference corpus with the same `instruction`, `scene` and `output` fields. Review localization of clarification and unsupported text. Exact step matching is stricter than CAD equivalence because aliases and alternative constructions can differ. Use the TypeScript executor with each matching scene to verify executable predictions and compare geometric outcomes with the expected ones.

```sh
python ai-service/benchmark.py datasets/ai/test.jsonl \
  --limit 25 --warmup 2 --predictions /tmp/csg-ai-english-predictions.jsonl
python ai-service/benchmark.py /path/to/held-out-arabic.jsonl \
  --limit 25 --warmup 2 --predictions /tmp/csg-ai-arabic-predictions.jsonl
```

The harness creates a new predictions file and refuses to overwrite an existing one. Each successful prediction retains its original row number and plan for replay and review.

## Verification

The model-free service suite passed all 14 tests. The repository TypeScript suite passed all 27 test entries, including dataset and headless CAD checks. The frontend build, backend TypeScript build, bridge type check and lint passed. The backend authentication test passed with an isolated TLS-enabled MySQL instance. The CPU image built, and its Compose service returned liveness plus the expected failed readiness response with an empty adapter directory. The CUDA Compose configuration also parsed successfully.

### Original-adapter CPU smoke test

The pinned base and original English adapter ran on an Intel Core i5-1245U with PyTorch 2.14.1 CPU, bfloat16, four threads, and the 512-token output cap. The original archive SHA-256 was `76c3f90f5882b3b78a68b5c6361e3ba42cf94a247a88a14d9d94a9180395d308`. The Uvicorn process peaked at approximately 3.46 GiB resident memory. Timings are end-to-end for four sequential requests per language after readiness, with no warmup.

| Input | Valid AIPlans | Expected status matches | p50 | p95 |
| --- | ---: | ---: | ---: | ---: |
| English | 4/4 | 2/4 | 16.80 s | 21.23 s |
| Arabic | 3/4 | 2/4 | 18.91 s | 23.08 s |

The eight requests used an empty scene and the following paired fixtures.

| English | Arabic | Expected |
| --- | --- | --- |
| Create a cube with 20 mm sides. | أنشئ مكعبًا طول ضلعه ٢٠ مم. | Create a 20 mm cube |
| Create a cylinder with radius 4 mm, height 10 mm, and 12 radial segments. | اعمل أسطوانة نصف قطرها ٤ mm وارتفاعها ١٠ mm، بـ ١٢ ضلعًا. | Create the specified faceted cylinder |
| Create a cube. | أنشئ مكعبًا. | Ask for the missing dimension |
| Apply a fillet of radius 2 mm to every edge. | دوّر حواف المجسم بالتدوير الهندسي (fillet) بنصف قطر ٢ مم. | Report an unsupported operation |

The TypeScript executor produced the requested 20 mm cube from both languages, with volume 8,000 mm³ and bounds of −10 to 10 mm on all axes. The English cylinder replay produced 480 mm³, matching a regular 12-sided cross section extruded 10 mm, with bounds of ±4 mm on X and Z and ±5 mm on Y. The model added a `result` alias to the primitive plans, so exact step matching scored zero on those reference plans. The Arabic cylinder response failed strict validation and returned HTTP 502. The English underspecified cube produced a 75 mm cube, and both fillet requests returned clarification questions. The Arabic cube clarification was in Arabic and asked for area.

The same adapter and cached base also ran in the CPU Compose container on this SELinux host. With the SELinux overlay, readiness took 6 seconds and the English 20 mm cube request returned a validated plan in 17.31 seconds.

This smoke test measures the original English adapter on both input languages. The bilingual adapter was unavailable. Its Arabic quality still needs held-out evaluation, and CUDA and quantized inference need tests on compatible hardware.
