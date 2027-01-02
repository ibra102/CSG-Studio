"""Stage the training exports and orchestrate the two matched Colab runs."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED

from cohort import digest, require, rows
from full import ADAPTERS, TOKENIZER, ORIGINAL_ARCHIVE, bundle_manifest, load_prediction_run, prediction_checkpoint

ARCHIVES = {
    "english": ("csg_adapter.zip", ORIGINAL_ARCHIVE),
    "bilingual": ("csg_bilingual_adapter.zip", "07333248b279655c2ef60bf26461e9219db13af66591335d3b8e14fd3082a1f3"),
}
ADAPTER_FILES = {
    "adapter_config.json", "adapter_model.safetensors", "csg_training_metadata.json",
    "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "added_tokens.json",
    "chat_template.jinja", "vocab.json", "merges.txt",
}


def stage_adapter(path, target, label):
    require(path.is_file(), f"Missing adapter ZIP: {path.name}")
    require(digest(path) == ARCHIVES[label][1], f"{path.name} differs from the expected {label} training export")
    target.mkdir(parents=True, exist_ok=True)
    with ZipFile(path) as archive:
        members = archive.namelist()
        require(len(members) == len(set(members)) and ADAPTER_FILES <= set(members),
                f"Missing or repeated files in {path.name}")
        archive.extractall(target, sorted(ADAPTER_FILES))
    require(digest(target / "adapter_model.safetensors") == ADAPTERS[label], "Adapter weights mismatch")
    require(digest(target / "tokenizer.json") == TOKENIZER, "Adapter tokenizer mismatch")


def colab_cases(bundle):
    manifest = bundle_manifest(bundle)
    settings = manifest["settings"]
    require((settings["device"], settings["precision"], settings["loading"], settings["batch_size"],
             settings["decoding"], settings["max_new_tokens"]) ==
            ("cuda", "float16", "4bit", 1, "greedy", 512), "Expected the frozen Colab NF4 profile")
    request_rows = rows(bundle / "requests.jsonl")
    expected = [f"{language}-{index:03}" for language, count in (("en", 150), ("ar", 60))
                for index in range(1, count + 1)]
    require([row.get("case_id") for row in request_rows] == expected and manifest["case_counts"] == {"en": 150, "ar": 60},
            "Expected all 210 requests in canonical order")
    require(all(set(row) == {"case_id", "instruction", "scene", "prompt_sha256"} for row in request_rows),
            "Unexpected field in the label-free request bundle")
    return manifest, {row["case_id"]: {**row, "language": row["case_id"].split("-")[0]} for row in request_rows}


def pack_completed(bundle, runs, output):
    manifest, cases = colab_cases(bundle)
    records = []
    for label in ARCHIVES:
        run, predictions = load_prediction_run(bundle, manifest, cases, runs / label)
        require(run["label"] == label and run["kind"] == "matched" and len(predictions) == 210,
                f"{label} run is not a complete matched prediction run")
        records.append(run)
    require(records[0]["runtime"] == records[1]["runtime"], "Both adapters must use the same runtime")
    temp = output.with_suffix(".partial.zip")
    with ZipFile(temp, "w", ZIP_DEFLATED) as archive:
        for label in ARCHIVES:
            for name in ("run.json", "predictions.jsonl"):
                archive.write(runs / label / name, f"{label}/{name}")
    os.replace(temp, output)
    return output


def run_both(bundle, archives, scratch, runs):
    manifest, cases = colab_cases(bundle)
    # Check that the inputs for both adapters are present before doing any inference.
    for label, (filename, _) in ARCHIVES.items():
        stage_adapter(archives / filename, scratch / label, label)
    runs.mkdir(parents=True, exist_ok=True)
    for label in ARCHIVES:
        target = runs / label
        if (target / "run.json").is_file():
            run, _ = load_prediction_run(bundle, manifest, cases, target)
            require(run["label"] == label, f"Incorrect run in {target}")
            print(f"{label}: already complete (210/210)", flush=True)
            continue
        command = [sys.executable, str(Path(__file__).with_name("full.py")), "generate",
                   str(bundle), label, str(scratch / label), str(target), "--allow-download"]
        source_manifest = bundle.parent / "SHA256SUMS.json"
        if source_manifest.is_file():
            command.extend(["--source-sha256", digest(source_manifest)])
        other = runs / ("bilingual" if label == "english" else "english") / "run.json"
        if other.is_file():
            command.extend(["--reference-run", str(other)])
        if (target / "checkpoint.json").is_file():
            completed, _, _ = prediction_checkpoint(target / "predictions.jsonl")
            print(f"{label}: resuming at {len(completed)}/210 saved", flush=True)
            command.append("--resume")
        # One subprocess per adapter lets the first release its entire CUDA context.
        subprocess.run(command, check=True)
    return pack_completed(bundle, runs, runs / "csg_matched_predictions.zip")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("archives", type=Path)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("runs", type=Path)
    args = parser.parse_args()
    print(run_both(args.bundle, args.archives, args.scratch, args.runs))


if __name__ == "__main__":
    main()
