"""Build the public-to-Colab payload using an explicit source and artifact allowlist."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / "benchmarks/adapters"))
sys.path.insert(0, str(REPO / "ai-service"))
from full import prepare

SOURCE = (
    "benchmarks/adapters/full.py", "benchmarks/adapters/cohort.py", "benchmarks/adapters/failures.py",
    "benchmarks/adapters/colab_runner.py", "benchmarks/adapters/colab/requirements-colab.txt",
    "ai-service/csg_inference/__init__.py", "ai-service/csg_inference/config.py",
    "ai-service/csg_inference/errors.py", "ai-service/csg_inference/model.py", "ai-service/csg_inference/protocol.py",
)
BUNDLE = ("bundle/manifest.json", "bundle/requests.jsonl")
BUNDLE_NAME = "csg_colab_bundle.zip"
NOTEBOOK_NAME = "CSG_Studio_Full_Adapter_Evaluation.ipynb"


def cell(kind, source):
    base = {"cell_type": kind, "metadata": {}, "source": source.strip().splitlines(keepends=True)}
    if kind == "code":
        base.update(execution_count=None, outputs=[])
    return base


def notebook():
    return {
        "nbformat": 4, "nbformat_minor": 0,
        "metadata": {"accelerator": "GPU", "colab": {"gpuType": "T4", "provenance": []},
                     "kernelspec": {"display_name": "Python 3", "name": "python3"}},
        "cells": [
            cell("markdown", """
# CSG Studio | Full matched adapter evaluation

This inference-only notebook runs the original and bilingual adapters on every held-out request. Each run writes 150 English and 60 Arabic predictions, for 420 total.

1. In Google Drive, create `MyDrive/CSGAdapterEvaluation` and upload `csg_colab_bundle.zip`, `csg_adapter.zip`, and `csg_bilingual_adapter.zip` unchanged.
2. Open this notebook in Colab and select **Runtime → Change runtime type → T4 GPU**.
3. Run all cells, then authorize the Drive mount when prompted. Use a private Drive folder for your adapter archives.
4. If interrupted, reconnect using the same GPU type and software versions, then run all cells again. Use the same folder and bundle. The runner resumes the saved rows.

The bundle contains instructions and scenes, plus the code required for inference. Keep your scoring labels on your local machine.
"""),
            cell("code", """
from pathlib import Path
from google.colab import drive

drive.mount("/content/drive")
DRIVE_DIR = Path("/content/drive/MyDrive/CSGAdapterEvaluation")
LOCAL_DIR = Path("/content/csg-adapter-eval")
assert DRIVE_DIR.is_dir(), "Create CSGAdapterEvaluation in Drive or edit DRIVE_DIR."
expected_uploads = ("csg_colab_bundle.zip", "csg_adapter.zip", "csg_bilingual_adapter.zip")
missing = [name for name in expected_uploads if not (DRIVE_DIR / name).is_file()]
if missing:
    raise FileNotFoundError("Upload these files to DRIVE_DIR: " + ", ".join(missing))
"""),
            cell("code", f"""
import hashlib
import json
from zipfile import ZipFile

allowed = {list(SOURCE + BUNDLE)!r}
bundle_file = DRIVE_DIR / "csg_colab_bundle.zip"
with bundle_file.open("rb") as stream:
    bundle_id = hashlib.file_digest(stream, "sha256").hexdigest()[:16]
work = LOCAL_DIR / bundle_id
work.mkdir(parents=True, exist_ok=True)
with ZipFile(bundle_file) as archive:
    members = archive.namelist()
    if sorted(members) != sorted(allowed + ["SHA256SUMS.json"]):
        raise ValueError("Unexpected or duplicate bundle contents.")
    checksums = json.loads(archive.read("SHA256SUMS.json"))
    if set(checksums) != set(allowed):
        raise ValueError("The file manifest differs from the notebook's allowlist.")
    for name in allowed:
        contents = archive.read(name)
        if hashlib.sha256(contents).hexdigest() != checksums[name]:
            raise ValueError(f"Checksum mismatch for {{name}}")
        target = work / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(contents)
    (work / "SHA256SUMS.json").write_bytes(archive.read("SHA256SUMS.json"))
run_dir = DRIVE_DIR / ("matched-" + bundle_id)
print(f"Drive output folder: {{run_dir}}")
"""),
            cell("markdown", """
The setup retains Colab's CUDA build of PyTorch and pins the other inference packages. It tests a real NF4 operation before starting the adapters. Compatible runtimes can differ across Colab sessions. The runner checks recorded package and GPU identities before accepting a resume or a matched result.
"""),
            cell("code", """
import importlib.metadata
import os
import subprocess
import sys

torch_version = importlib.metadata.version("torch")
subprocess.run([
    sys.executable, "-m", "pip", "install", "-q",
    "-r", str(work / "benchmarks/adapters/colab/requirements-colab.txt"),
    "torch==" + torch_version,
], check=True)
subprocess.run([sys.executable, "-c", '''
import torch
import bitsandbytes as bnb

if not torch.cuda.is_available() or torch.cuda.get_device_capability() < (7, 5):
    raise RuntimeError("Select a T4 or compatible NVIDIA GPU runtime.")
layer = bnb.nn.Linear4bit(64, 64, bias=False, compute_dtype=torch.float16,
                          compress_statistics=True, quant_type="nf4").to("cuda")
with torch.inference_mode():
    result = layer(torch.ones((1, 64), device="cuda", dtype=torch.float16))
    if not torch.isfinite(result).all().item():
        raise RuntimeError("NF4 GPU preflight produced a nonfinite result.")
print("NF4 ready:", torch.cuda.get_device_name(), "| PyTorch", torch.__version__)
'''], check=True)
env = {
    **os.environ,
    "PYTHONPATH": str(work / "ai-service"),
    "HF_HOME": str(LOCAL_DIR / "hf-cache"),
    "HF_HUB_DISABLE_IMPLICIT_TOKEN": "1",
    "TOKENIZERS_PARALLELISM": "false",
    "PYTHONDONTWRITEBYTECODE": "1",
}
env.pop("HF_TOKEN", None)
env.pop("HUGGING_FACE_HUB_TOKEN", None)
"""),
            cell("code", """
# Each adapter runs in its own subprocess. Safe to rerun after a disconnect.
subprocess.run([
    sys.executable, "-u", str(work / "benchmarks/adapters/colab_runner.py"),
    str(work / "bundle"), str(DRIVE_DIR), str(work / "adapters"), str(run_dir),
], env=env, check=True)
"""),
            cell("code", """
from google.colab import files
result_zip = run_dir / "csg_matched_predictions.zip"
if not result_zip.is_file():
    raise FileNotFoundError("Finish both runs to package the predictions.")
print(f"Completed prediction ZIP: {result_zip}")
files.download(str(result_zip))
"""),
            cell("markdown", r"""
## Score locally

Extract the prediction ZIP, then run the existing commands from the CSG Studio repository root (with the inference HTTP dependencies and Node 24+ installed):

```sh
export PYTHONPATH="$PWD/ai-service"
python benchmarks/adapters/full.py prepare \
  ~/Downloads/CSG_Studio_Arabic_Baseline_60.jsonl /tmp/csg-full-bundle
python benchmarks/adapters/full.py score /tmp/csg-full-bundle /tmp/csg-full-scored \
  /path/to/extracted/english /path/to/extracted/bilingual
```

The scorer validates AIPlans, replays the CAD geometry and emits grouped metrics plus a dialogue review queue. Use the exact bundle profile and repository version used to build this upload. See `benchmarks/adapters/FULL_EVALUATION.md` for the review format.
"""),
        ],
    }


def build(arabic, output):
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as folder:
        bundle = Path(folder) / "bundle"
        prepare(argparse.Namespace(arabic=arabic, bundle=bundle, device="cuda", precision="float16",
                                   loading="4bit", max_new_tokens=512))
        payload = {name: (REPO / name).read_bytes() for name in SOURCE}
        payload.update({name: (bundle.parent / name).read_bytes() for name in BUNDLE})
    manifest = {name: hashlib.sha256(contents).hexdigest() for name, contents in payload.items()}
    payload["SHA256SUMS.json"] = (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode()
    with ZipFile(output / BUNDLE_NAME, "w", ZIP_DEFLATED) as archive:
        for name, contents in sorted(payload.items()):
            member = ZipInfo(name)
            member.compress_type = ZIP_DEFLATED
            archive.writestr(member, contents)
    (output / NOTEBOOK_NAME).write_text(json.dumps(notebook(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arabic", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    build(args.arabic, args.output)
