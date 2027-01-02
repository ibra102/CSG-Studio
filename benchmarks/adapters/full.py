"""Prepare, generate or import, and score all held-out CAD evaluation requests."""
import argparse
from collections import Counter, defaultdict
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import tempfile
from threading import Event
from time import perf_counter
from zipfile import ZipFile

from csg_inference.protocol import BASE_MODEL, BASE_REVISION, EOS_TOKEN_ID, PAD_TOKEN_ID, PROTOCOL, PROMPT_TEMPLATE, make_prompt
from cohort import EN_SHA, AR_SHA, build_full, coverage_audit, digest, dump, require, rows, write_json, write_jsonl
from failures import classify, explicit_transform_match

HERE = Path(__file__).resolve().parent
ADAPTERS = {
    "english": "128d82caa779d71046fa597385f7edc71a36eda1df8643fc2ec711689d9595f8",
    "bilingual": "3e0b74babc35c32876889ba35a882bbee9d821871640cc7e29c46eca82030166",
}
TOKENIZER = "9c5ae00e602b8860cbd784ba82a8aa14e8feecec692e7076590d014d7b7fdafa"
ORIGINAL_ARCHIVE = "76c3f90f5882b3b78a68b5c6361e3ba42cf94a247a88a14d9d94a9180395d308"


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def request(row):
    return {"case_id": row["case_id"], "instruction": row["instruction"], "scene": row["scene"],
            "prompt_sha256": sha(make_prompt(row["instruction"], row["scene"]))}


def prepare(args):
    cases, evidence = build_full(args.arabic)
    require(args.device != "cpu" or (args.precision != "float16" and args.loading == "standard"),
            "CPU requires float32 or bfloat16 with standard loading")
    args.bundle.mkdir(parents=True, exist_ok=False)
    requests = args.bundle / "requests.jsonl"
    labels = args.bundle / "cases.jsonl"
    write_jsonl(requests, map(request, cases))
    write_jsonl(labels, cases)
    write_json(args.bundle / "manifest.json", {
        "format": 1, "model": BASE_MODEL, "revision": BASE_REVISION, "tokenizer_sha256": TOKENIZER,
        "adapter_weights": ADAPTERS, "requests_sha256": digest(requests), "cases_sha256": digest(labels),
        "protocol_sha256": sha(PROTOCOL), "template_sha256": sha(PROMPT_TEMPLATE),
        "settings": {"device": args.device, "precision": args.precision, "loading": args.loading,
                     "max_new_tokens": args.max_new_tokens, "cpu_threads": 4, "batch_size": 1, "decoding": "greedy",
                     "eos_token_id": EOS_TOKEN_ID, "pad_token_id": PAD_TOKEN_ID},
        "case_counts": dict(Counter(r["language"] for r in cases)), **evidence,
    })
    write_json(args.bundle / "coverage.json", coverage_audit(args.arabic))


def bundle_manifest(bundle):
    manifest = json.loads((bundle / "manifest.json").read_text())
    require(manifest["format"] == 1 and manifest["model"] == BASE_MODEL and manifest["revision"] == BASE_REVISION and
            manifest["protocol_sha256"] == sha(PROTOCOL) and manifest["template_sha256"] == sha(PROMPT_TEMPLATE) and
            manifest["adapter_weights"] == ADAPTERS and manifest["tokenizer_sha256"] == TOKENIZER,
            "Bundle identity or prompt protocol mismatch")
    require(digest(bundle / "requests.jsonl") == manifest["requests_sha256"], "Request file hash mismatch")
    return manifest


def commit_json(path, value):
    """Publish a complete sidecar on the same filesystem as its temporary file."""
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                     prefix=f".{path.name}-", delete=False) as stream:
        temp = Path(stream.name)
        try:
            print(dump(value), file=stream)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def prediction_checkpoint(path):
    """Recover complete records after a disconnect during the final JSONL append."""
    if not path.exists():
        return [], 0, False
    data = path.read_bytes()
    incomplete = bool(data and not data.endswith(b"\n"))
    lines = data.splitlines(keepends=True)
    completed = []
    offset = 0
    for index, line in enumerate(lines):
        try:
            completed.append(json.loads(line))
        except (ValueError, UnicodeError):
            require(incomplete and index == len(lines) - 1, "Corrupt complete prediction record")
            return completed, offset, False
        offset += len(line)
    return completed, offset, incomplete


def repair_checkpoint(path, offset, add_newline):
    if path.exists() and (add_newline or offset < path.stat().st_size):
        with path.open("r+b") as stream:
            stream.truncate(offset)
            if add_newline:
                stream.seek(offset)
                stream.write(b"\n")
            stream.flush()
            os.fsync(stream.fileno())


def generate(args):
    from csg_inference.config import Settings
    from csg_inference.errors import ServiceError
    from csg_inference.model import load_model

    manifest = bundle_manifest(args.bundle)
    weights_sha = digest(args.adapter / "adapter_model.safetensors")
    require(weights_sha == ADAPTERS[args.label], "Extracted weights do not match the selected adapter")
    require(digest(args.adapter / "tokenizer.json") == TOKENIZER, "Tokenizer hash mismatch")
    settings = manifest["settings"]
    runtime = Settings(adapter_path=args.adapter, allow_download=args.allow_download,
                       **{k: settings[k] for k in ("device", "precision", "loading", "max_new_tokens", "cpu_threads")})
    require(settings["batch_size"] == 1 and settings["decoding"] == "greedy" and
            (settings["eos_token_id"], settings["pad_token_id"]) == (EOS_TOKEN_ID, PAD_TOKEN_ID),
            "Unsupported generation settings")
    generator = load_model(runtime)
    torch = generator.torch
    require(generator.device == settings["device"], "The actual inference device differs from the bundle")
    if generator.device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    versions = {p: importlib.metadata.version(p) for p in ("torch", "transformers", "peft", "accelerate")}
    if settings["loading"] != "standard":
        versions["bitsandbytes"] = importlib.metadata.version("bitsandbytes")
    device = torch.cuda.get_device_name() if generator.device == "cuda" else (platform.processor() or platform.machine())
    run = {
        "format": 1, "kind": "matched", "label": args.label, "weights_sha256": weights_sha,
        "manifest_sha256": digest(args.bundle / "manifest.json"), "settings": settings,
        "runtime": {"versions": versions, "device_name": device, "cuda": torch.version.cuda},
    }
    if getattr(args, "source_sha256", None):
        run["runtime"]["source_sha256"] = args.source_sha256
    if getattr(args, "reference_run", None):
        other = json.loads(args.reference_run.read_text())
        require(other["manifest_sha256"] == run["manifest_sha256"] and other["runtime"] == run["runtime"],
                "The other adapter ran on a different runtime. Match that runtime before continuing.")

    requests = rows(args.bundle / "requests.jsonl")
    predictions = args.output / "predictions.jsonl"
    checkpoint = args.output / "checkpoint.json"
    completed = []
    if args.resume:
        require(not (args.output / "run.json").exists(), "The prediction run is already complete")
        require(json.loads(checkpoint.read_text()) == run, "Resume checkpoint uses different inputs or runtime")
        completed, offset, add_newline = prediction_checkpoint(predictions)
        require(len(completed) <= len(requests) and all(
            (x.get("case_id"), x.get("prompt_sha256")) == (y["case_id"], y["prompt_sha256"])
            for x, y in zip(completed, requests)
        ), "Checkpoint predictions do not form a valid prefix")
        repair_checkpoint(predictions, offset, add_newline)
    else:
        args.output.mkdir(parents=True, exist_ok=True)
        pending_sidecars = list(args.output.iterdir())
        require(all(p.is_file() and p.name.startswith(".checkpoint.json-") for p in pending_sidecars),
                "Output directory already contains a run")
        for path in pending_sidecars:
            path.unlink()
        commit_json(checkpoint, run)
    with predictions.open("a" if args.resume else "x", encoding="utf-8") as stream:
        for item in requests[len(completed):]:
            prompt = make_prompt(item["instruction"], item["scene"])
            require(sha(prompt) == item["prompt_sha256"], f"Prompt changed for {item['case_id']}")
            start = perf_counter()
            raw, error = None, None
            try:
                raw = generator.generate(prompt, float("inf"), Event())
            except ServiceError as exc:
                error = exc.code
            elapsed = perf_counter() - start
            memory = {"peak_process_rss_kib_linux": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                      "peak_cuda_allocated_bytes": torch.cuda.max_memory_allocated() if generator.device == "cuda" else None}
            print(dump({"case_id": item["case_id"], "prompt_sha256": item["prompt_sha256"],
                        "raw": raw, "generation_error": error, "seconds": elapsed, "memory": memory}),
                  file=stream, flush=True)
            os.fsync(stream.fileno())
            print(f"{args.label} {item['case_id']} saved", flush=True)
    peaks = defaultdict(list)
    for row in rows(predictions):
        for key, value in row.get("memory", {}).items():
            if value is not None:
                peaks[key].append(value)
    commit_json(args.output / "run.json", {
        **run, "predictions_sha256": digest(predictions), "resumed": args.resume,
        "memory": {key: max(peaks[key], default=None)
                   for key in ("peak_process_rss_kib_linux", "peak_cuda_allocated_bytes")},
    })



def legacy(args):
    manifest = bundle_manifest(args.bundle)
    labels = {r["case_id"]: r for r in rows(args.bundle / "cases.jsonl")}
    require(digest(args.bundle / "cases.jsonl") == manifest["cases_sha256"], "Case file hash mismatch")
    lang = args.language
    member = {"en": "test_validation_predictions.jsonl", "ar": "arabic_predictions.jsonl"}[lang]
    with ZipFile(args.archive) as archive:
        identity = json.loads(archive.read("evaluation_identity.json"))
        raw = [json.loads(line) for line in archive.read(member).splitlines()]
    require(identity.get("model_id") == BASE_MODEL and identity.get("base_revision") == BASE_REVISION and
            identity.get("adapter_sha256") == ORIGINAL_ARCHIVE and identity.get("prompt_protocol") == PROTOCOL,
            "Unrecognized historical adapter or prompt")
    require((identity.get("test_sha256") == EN_SHA if lang == "en" else
             identity.get("source_test_sha256") == EN_SHA and identity.get("benchmark_sha256") == AR_SHA),
            "Historical dataset identity differs")
    selected = {}
    for old in raw:
        require(type(old.get("validation_index")) is int, "Missing historical source index")
        key = f"{lang}-{old['validation_index'] + 1:03}"
        require(key in labels and key not in selected, f"Unknown or repeated historical case {key}")
        gold = labels[key]
        require((old["instruction"], old["scene"], old["expected"]) ==
                (gold["instruction"], gold["scene"], gold["output"]), f"Historical row mismatch for {key}")
        require(lang == "en" or old["source_test_index"] == gold["test_line"] - 1, "Wrong Arabic pair")
        selected[key] = {"case_id": key, "prompt_sha256": request(gold)["prompt_sha256"], "raw": old["raw"],
                         "batch_seconds": old["batch_generation_seconds"], "batch_first": old["batch_first"]}
    require(set(selected) == {k for k in labels if k.startswith(lang + "-")}, "Incomplete historical run")
    args.output.mkdir(parents=True, exist_ok=False)
    write_jsonl(args.output / "predictions.jsonl", selected.values())
    write_json(args.output / "run.json", {
        "format": 1, "kind": "historical", "label": f"original-colab-{lang}",
        "weights_sha256": ADAPTERS["english"], "manifest_sha256": digest(args.bundle / "manifest.json"),
        "predictions_sha256": digest(args.output / "predictions.jsonl"), "archive_sha256": digest(args.archive),
        "language": lang, "settings": identity,
    })


def load_prediction_run(bundle, manifest, cases, directory):
    run = json.loads((directory / "run.json").read_text())
    require(run.get("format") == 1 and run.get("kind") in ("matched", "historical"), "Unknown run format")
    require(run.get("manifest_sha256") == digest(bundle / "manifest.json"), "Prediction run uses a different bundle")
    require(run.get("predictions_sha256") == digest(directory / "predictions.jsonl"), "Prediction file hash mismatch")
    historical = run["kind"] == "historical"
    if not historical:
        require(run.get("settings") == manifest["settings"] and
                ADAPTERS.get(run.get("label")) == run.get("weights_sha256") and run.get("weights_sha256") in ADAPTERS.values()
                and isinstance(run.get("runtime"), dict),
                "Prediction run has different settings, adapter weights, or missing runtime provenance")
    expected = {k for k, r in cases.items() if not historical or r["language"] == run.get("language")}
    supplied = {}
    for value in rows(directory / "predictions.jsonl"):
        key = value.get("case_id")
        require(isinstance(key, str) and key in expected and key not in supplied, f"Unknown or repeated case {key}")
        require(value.get("prompt_sha256") == request(cases[key])["prompt_sha256"], f"Prompt hash differs for {key}")
        require(isinstance(value.get("raw"), str) or
                (value.get("raw") is None and isinstance(value.get("generation_error"), str)),
                f"Missing raw output or generation error for {key}")
        supplied[key] = value
    require(set(supplied) == expected and bool(expected), f"Incomplete predictions in {directory}")
    return run, supplied


def review_row(row, reviews):
    expected = row["output"]["status"]
    plan = row["plan"]
    dialogue = expected != "ok"
    exact = row["schemaValid"] and plan == row["output"]
    decision = reviews.pop((row["run"], row["case_id"]), None)
    if decision:
        require(dialogue and row["statusMatch"] and not exact and
                decision["response_sha256"] == sha(row["raw"]), f"Stale or inapplicable review for {row['case_id']}")
    explicit = explicit_transform_match(row) if not dialogue else None
    if not dialogue:
        semantic = row["visibleMeshMatch"] and explicit is not False
    elif exact:
        semantic = True
    elif not row["statusMatch"]:
        semantic = False
    else:
        semantic = decision["correct"] if decision else None
    return {**row, "exactPlan": exact, "semanticCorrect": semantic, "explicitTransformMatch": explicit,
            "review": decision, "failureEvidence": classify(row, semantic)}


def count(values):
    flags = list(values)
    return {"correct": flags.count(True), "incorrect": flags.count(False), "pending": flags.count(None),
            "total": len(flags)}


def metrics(group):
    executable = [r for r in group if r["output"]["status"] == "ok"]
    emitted = [r for r in group if r["plan"] and r["plan"]["status"] == "ok"]
    expected_status = lambda s: [r for r in group if r["output"]["status"] == s]
    return {
        "schema_validity": count(r["schemaValid"] for r in group),
        "status_accuracy": count(r["statusMatch"] for r in group),
        "cad_success_expected_executable": count(r["executed"] for r in executable),
        "cad_success_emitted_executable": count(r["executed"] for r in emitted),
        "visible_geometry_accuracy": count(r["visibleMeshMatch"] for r in executable),
        "exact_plan_match": count(r["exactPlan"] for r in group),
        "semantic_accuracy": count(r["semanticCorrect"] for r in group),
        "clarification_accuracy": count(r["semanticCorrect"] for r in expected_status("clarify")),
        "unsupported_detection": count(r["statusMatch"] for r in expected_status("unsupported")),
        "unsupported_reason_accuracy": count(r["semanticCorrect"] for r in expected_status("unsupported")),
        "failure_tags": dict(sorted(Counter(t for r in group for t in r["failureEvidence"]).items())),
    }


def score(args):
    from csg_inference.errors import ServiceError
    from csg_inference.validation import parse_plan

    manifest = bundle_manifest(args.bundle)
    path = args.bundle / "cases.jsonl"
    require(digest(path) == manifest["cases_sha256"], "Case file hash mismatch")
    cases = {r["case_id"]: r for r in rows(path)}
    runs = [load_prediction_run(args.bundle, manifest, cases, d) for d in args.runs]
    labels = {r["label"] for r, _ in runs}
    require(len(labels) == len(runs), "Duplicate run labels")
    comparable = len(runs) == 2 and labels == set(ADAPTERS) and all(r["kind"] == "matched" for r, _ in runs)
    if len(runs) > 1 and any(r["kind"] == "matched" for r, _ in runs):
        require(comparable and runs[0][0]["runtime"] == runs[1][0]["runtime"],
                "Matched comparison requires both adapters and identical runtime provenance")
    pending = []
    for run, predictions in runs:
        for key, case in cases.items():
            if key not in predictions:
                continue
            prediction = predictions[key]
            raw = prediction.get("raw")
            candidate, parse_error = None, None
            if raw is not None:
                try:
                    candidate = parse_plan(raw)
                except ServiceError as exc:
                    parse_error = str(exc)
            pending.append({**case, "run": run["label"], "candidate": candidate, "plan": candidate, "raw": raw,
                            "parseError": parse_error, "generationError": prediction.get("generation_error"),
                            "timing": {k: v for k, v in prediction.items() if k in ("seconds", "batch_seconds", "batch_first")}})
    outcome = subprocess.run(["node", str(HERE / "score.mts"), "-"], text=True, encoding="utf-8",
                             input="\n".join(map(dump, pending)), capture_output=True, check=False)
    if outcome.returncode:
        raise RuntimeError(outcome.stderr)
    require(len(outcome.stdout.splitlines()) == len(pending), "The CAD scorer returned the wrong number of rows")
    reviews = {}
    if args.review:
        for item in rows(args.review):
            key = (item["run"], item["case_id"])
            require(key not in reviews and type(item["correct"]) is bool and isinstance(item.get("reason"), str) and
                    item["reason"].strip(), "Dialogue review needs a unique case, boolean verdict and evidence")
            reviews[key] = item
    scored = [review_row(json.loads(line), reviews) for line in outcome.stdout.splitlines()]
    require(not reviews, "Dialogue review references rows outside this scoring run")
    groups = defaultdict(list)
    for row in scored:
        for lang, family in (("all", "all"), (row["language"], "all"), (row["language"], row["family"])):
            groups[(row["run"], lang, family)].append(row)
    metrics_rows = [{"run": k[0], "language": k[1], "family": k[2], **metrics(v)} for k, v in sorted(groups.items())]
    args.output.mkdir(parents=True, exist_ok=False)
    write_jsonl(args.output / "scored.jsonl", scored)
    write_json(args.output / "metrics.json", {"matched_comparison": comparable, "runs": [r for r, _ in runs],
                                               "groups": metrics_rows})
    write_jsonl(args.output / "dialogue-review-queue.jsonl", (
        {k: row[k] for k in ("run", "case_id", "language", "instruction", "output", "plan")} |
        {"response_sha256": sha(row["raw"])} for row in scored if row["semanticCorrect"] is None
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    setup = commands.add_parser("prepare")
    setup.add_argument("arabic", type=Path)
    setup.add_argument("bundle", type=Path)
    setup.add_argument("--device", choices=("cpu", "cuda"), default="cuda")
    setup.add_argument("--precision", choices=("float16", "bfloat16", "float32"), default="float16")
    setup.add_argument("--loading", choices=("standard", "4bit", "8bit"), default="4bit")
    setup.add_argument("--max-new-tokens", type=int, choices=range(1, 513), default=512, metavar="1..512")
    setup.set_defaults(function=prepare)
    remote = commands.add_parser("generate")
    remote.add_argument("bundle", type=Path)
    remote.add_argument("label", choices=ADAPTERS)
    remote.add_argument("adapter", type=Path)
    remote.add_argument("output", type=Path)
    remote.add_argument("--allow-download", action="store_true")
    remote.add_argument("--resume", action="store_true")
    remote.add_argument("--source-sha256")
    remote.add_argument("--reference-run", type=Path)
    remote.set_defaults(function=generate)
    old = commands.add_parser("legacy-import")
    old.add_argument("bundle", type=Path)
    old.add_argument("language", choices=("en", "ar"))
    old.add_argument("archive", type=Path)
    old.add_argument("output", type=Path)
    old.set_defaults(function=legacy)
    local = commands.add_parser("score")
    local.add_argument("bundle", type=Path)
    local.add_argument("output", type=Path)
    local.add_argument("runs", type=Path, nargs="+")
    local.add_argument("--review", type=Path)
    local.set_defaults(function=score)
    args = parser.parse_args()
    try:
        args.function(args)
    except (ValueError, OSError, RuntimeError) as exc:
        parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
