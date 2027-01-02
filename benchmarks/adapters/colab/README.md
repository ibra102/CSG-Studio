2# Full matched evaluation on Google Colab

Download [the notebook](CSG_Studio_Full_Adapter_Evaluation.ipynb) and [the label-free upload ZIP](csg_colab_bundle.zip).

1. Make a private Drive folder at `MyDrive/CSGAdapterEvaluation`. Upload `csg_colab_bundle.zip` and your original `csg_adapter.zip` and `csg_bilingual_adapter.zip` archives unchanged.
2. Open the notebook in Google Colab. In **Runtime → Change runtime type**, select a T4 GPU. Run all cells and authorize the Drive mount.
3. Download `csg_matched_predictions.zip` from the final cell or from `MyDrive/CSGAdapterEvaluation/matched-<bundle ID>/`. The archive contains `english/` and `bilingual/`, each with 210 predictions and an existing-format `run.json`.
4. If the runtime disconnects, reopen the same notebook with the same upload ZIP, Drive folder, GPU type and software versions. Run all cells again. Finished adapters are skipped and interrupted ones resume after the last complete recorded prediction. If Colab supplies a different runtime, the provenance check rejects mixing outputs. Use the original runtime type and versions to resume.

The upload ZIP contains 150 English and 60 Arabic requests, their CAD scenes, the pinned generation profile, and the allowlisted runtime source. The model ZIPs are separate. Reference answers, training data, scored examples and private configuration stay local. The notebook checks the official adapter-archive hashes and extracts only the model and tokenizer files it needs. It downloads the pinned public base revision to temporary Colab storage and runs an actual NF4 kernel preflight. Both adapters use GPU float16 compute, NF4 with double quantization, one request at a time and greedy decoding with a 512-token cap. The pinned dependency set uses Colab's existing CUDA build of PyTorch and records the exact version and device. [NF4 and nested quantization](https://huggingface.co/docs/transformers/quantization/bitsandbytes)

The runner saves provenance before generating and flushes each prediction and its memory/timing data to Drive. Resume checks the case IDs and prompt hashes of the saved prefix. An incomplete final write is repaired before appending and a complete final row is retained even if its newline was interrupted. It validates both completed runs with the existing import contract before packaging them. Colab runtimes and GPU availability vary. [Google Colab FAQ](https://research.google.com/colaboratory/faq.html)

## Score locally

Install the lightweight `ai-service/requirements.txt` dependencies and use Node 24 or newer. Extract the downloaded **prediction** ZIP. From the CSG Studio root:

```sh
export PYTHONPATH="$PWD/ai-service"
python benchmarks/adapters/full.py prepare \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl /tmp/csg-full-bundle
python benchmarks/adapters/full.py score /tmp/csg-full-bundle /tmp/csg-full-scored \
  /path/to/extracted/english /path/to/extracted/bilingual
```

Use fresh output directories. Keep the default generation profile when preparing the local bundle so its identity matches. The scorer writes case-level geometry reports, per-family metrics, and the dialogue review queue. See [the full evaluation guide](../FULL_EVALUATION.md) for metrics definitions and dialogue review.

## Rebuild and verify

```sh
python benchmarks/adapters/colab/build.py \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl
PYTHONPATH=ai-service \
  CSG_EVAL_ARABIC="$HOME/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl" \
  CSG_ADAPTER_ARCHIVES="$HOME/Downloads" \
  python -m unittest discover -s benchmarks/adapters -p 'test_*.py' -v
```

The local integration test uses the two real adapter ZIPs and deterministic reference responses to simulate a runtime disconnect. It verifies the label-free payload, recovers the Drive-style checkpoint without regenerating completed requests, packages all 420 fixture predictions, and submits the package to the existing local TypeScript scorer. The actual Colab GPU run is performed when you open the notebook and run its cells.
