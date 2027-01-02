"""Repeatable held-out evaluation using the production loader and validation."""
import argparse
import hashlib
import json
from pathlib import Path
import resource
from threading import Event
from time import monotonic, perf_counter
from zipfile import ZipFile

from fastapi.testclient import TestClient
from safetensors import safe_open

from csg_inference.app import create_app
from csg_inference.config import Settings
from csg_inference.errors import ServiceError
from csg_inference.model import checked_adapter, load_model
from csg_inference.protocol import EOS_TOKEN_ID, PAD_TOKEN_ID, MAX_TRAINING_TOKENS, make_prompt
from csg_inference.validation import PlanValidator, parse_plan

ROOT = Path(__file__).resolve().parents[2]
# One-based Arabic baseline file rows. Group by expected answer length for batching.
SELECTED = (1, 5, 13, 35, 18, 36, 23, 27, 32, 9, 45, 14)
REQUIRED = {
    "adapter_config.json", "adapter_model.safetensors", "csg_training_metadata.json",
    "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "added_tokens.json",
    "chat_template.jinja", "vocab.json", "merges.txt",
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def rows(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def verify(archive, adapter, label):
    adapter.mkdir()
    with ZipFile(archive) as source:
        assert len(source.namelist()) == len(set(source.namelist()))
        assert REQUIRED <= set(source.namelist())
        assert source.testzip() is None
        source.extractall(adapter, members=sorted(REQUIRED))
    checked_adapter(adapter)
    meta = json.loads((adapter / "csg_training_metadata.json").read_text())
    dataset = ROOT / "datasets" / ("ai-bilingual" if label == "bilingual" else "ai")
    actual = {split: digest(dataset / f"{split}.jsonl") for split in ("train", "validation")}
    assert meta["data_sha256"] == actual and meta["test_used"] is False
    with safe_open(adapter / "adapter_model.safetensors", framework="pt", device="cpu") as weights:
        keys = weights.keys()
        sizes = {key: weights.get_slice(key).get_shape() for key in keys}
        elements = sum(shape[0] * shape[1] for shape in sizes.values())
        assert elements == meta["trainable_parameters"]
        input_modules = {key.removesuffix(".lora_A.weight") for key in keys if key.endswith(".lora_A.weight")}
        output_modules = {key.removesuffix(".lora_B.weight") for key in keys if key.endswith(".lora_B.weight")}
        assert input_modules == output_modules and 2 * len(input_modules) == len(keys)
        assert all(shape[0] == 16 if ".lora_A." in key else shape[1] == 16
                   for key, shape in sizes.items())
    return {
        "archive_sha256": digest(archive), "training_hashes": actual, "tensors": len(keys),
        "parameters": elements, "revision": meta["base_revision"], "checkpoint": meta["best_checkpoint"],
        "weights_sha256": digest(adapter / "adapter_model.safetensors"),
        "tokenizer_sha256": digest(adapter / "tokenizer.json"),
    }


def build_cases(arabic_path):
    english_path = ROOT / "datasets/ai/test.jsonl"
    english = rows(english_path)
    arabic = rows(arabic_path)
    seen = [r for name in ("ai-bilingual/train.jsonl", "ai-bilingual/validation.jsonl")
            for r in rows(ROOT / "datasets" / name)]
    seen_text = {" ".join(r["instruction"].casefold().split()) for r in seen}
    seen_design = {canonical([r["scene"], r["output"]]) for r in seen if r["output"]["status"] == "ok"}
    cases = []
    for index in SELECTED:
        ar = arabic[index - 1]
        en = english[ar["source_test_index"]]
        assert en["instruction"] == ar["english_instruction"] and en["output"] == ar["english_output"]
        assert en["scene"] == ar["scene"]
        assert en["output"]["status"] != "ok" or en["output"] == ar["output"]
        for language, row in (("en", en), ("ar", ar)):
            assert " ".join(row["instruction"].casefold().split()) not in seen_text
            assert row["output"]["status"] != "ok" or canonical([row["scene"], row["output"]]) not in seen_design
            cases.append({**{k: row[k] for k in ("scene", "instruction", "output")}, "language": language,
                          "arabic_line": index, "test_line": ar["source_test_index"] + 1, "family": ar["family"]})
    return cases, {"english_sha256": digest(english_path), "arabic_sha256": digest(arabic_path)}


def generate_batch(generator, cases):
    tok, torch = generator.tokenizer, generator.torch
    inputs = [tok.encode(make_prompt(case["instruction"], case["scene"]), add_special_tokens=False) for case in cases]
    length = max(map(len, inputs))
    assert length < MAX_TRAINING_TOKENS
    ids = torch.tensor([[PAD_TOKEN_ID] * (length - len(seq)) + seq for seq in inputs], dtype=torch.long)
    mask = torch.tensor([[0] * (length - len(seq)) + [1] * len(seq) for seq in inputs], dtype=torch.long)
    start = perf_counter()
    with torch.inference_mode():
        output = generator.model.generate(
            input_ids=ids, attention_mask=mask, do_sample=False, max_new_tokens=generator.max_new_tokens,
            eos_token_id=EOS_TOKEN_ID, pad_token_id=PAD_TOKEN_ID,
        )[:, length:].tolist()
    elapsed = perf_counter() - start
    result = []
    for seq in output:
        if EOS_TOKEN_ID in seq:
            seq = seq[:seq.index(EOS_TOKEN_ID)]
        result.append((tok.decode(seq, skip_special_tokens=True), len(seq)))
    return result, elapsed


def evaluate(args, cases, path):
    runtime = Settings(adapter_path=path, precision="bfloat16", cpu_threads=args.threads, max_new_tokens=args.max_tokens)
    start = perf_counter()
    generator = load_model(runtime)
    load_seconds = perf_counter() - start
    print(f"Loaded {args.label} in {load_seconds:.2f} seconds", flush=True)
    http_path = args.out / f"{args.label}-http.json"
    if args.reuse_http and http_path.exists():
        http = json.loads(http_path.read_text())
    else:
        app = create_app(runtime, loader=lambda _: generator)
        http = []
        with TestClient(app) as client:
            for _ in range(100):
                if client.get("/health/ready").status_code == 200:
                    break
                Event().wait(0.05)
            else:
                raise RuntimeError("Inference endpoint did not become ready")
            for case in [c for c in cases if c["arabic_line"] == 18]:
                start = perf_counter()
                response = client.post("/v1/plan", json={key: case[key] for key in ("instruction", "scene")})
                http.append({"language": case["language"], "seconds": perf_counter() - start,
                             "http_status": response.status_code, "body": response.json()})
                print(f"HTTP {args.label} {case['language']}: {http[-1]['seconds']:.2f}s", flush=True)
        (args.out / f"{args.label}-http.json").write_text(json.dumps(http, indent=2, ensure_ascii=False) + "\n")
    if args.http_only:
        return {"load_seconds": load_seconds, "peak_rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                "http_smoke": http, "threads": args.threads, "max_new_tokens": args.max_tokens}
    validator = PlanValidator(runtime)
    path = args.out / f"{args.label}.jsonl"
    completed = rows(path) if args.resume and path.exists() else []
    assert len(completed) <= len(cases)
    for prior, case in zip(completed, cases):
        assert all(prior[key] == value for key, value in case.items())
    mode = "a" if completed else "x"
    with path.open(mode, encoding="utf-8") as stream:
        for offset in range(len(completed), len(cases), args.batch_size):
            batch = cases[offset:offset + args.batch_size]
            decoded, seconds = generate_batch(generator, batch)
            for case, (raw, tokens) in zip(batch, decoded, strict=True):
                plan, error = None, None
                try:
                    parsed = parse_plan(raw)
                    validator.validate(parsed, case["scene"], monotonic() + 10, Event())
                    plan = parsed
                except ServiceError as exc:
                    error = exc.code
                print(json.dumps({**case, "plan": plan, "error": error, "raw": raw, "tokens": tokens,
                                  "batch": offset // args.batch_size, "batch_seconds": round(seconds, 4)},
                                 ensure_ascii=False), file=stream, flush=True)
            print(f"{args.label}: {offset + len(batch)}/{len(cases)} in batch {seconds:.2f}s", flush=True)
    return {"load_seconds": load_seconds, "peak_rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            "http_smoke": http, "batch_size": args.batch_size, "threads": args.threads, "max_new_tokens": args.max_tokens}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("label", choices=("english", "bilingual"))
    parser.add_argument("archive", type=Path)
    parser.add_argument("arabic_reference", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--max-tokens", type=int, default=320)
    parser.add_argument("--verify-only", action="store_true")
    parser.add_argument("--http-only", action="store_true")
    parser.add_argument("--reuse-http", action="store_true")
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cases, cohort = build_cases(args.arabic_reference)
    path = args.out / f"{args.label}-adapter"
    identity = args.out / f"{args.label}-identity.json"
    if not identity.exists():
        metadata = verify(args.archive, path, args.label)
        identity.write_text(json.dumps({"adapter": metadata, "cohort": cohort}, indent=2) + "\n")
        print(f"Verified {args.label}: {metadata}", flush=True)
    else:
        saved = json.loads(identity.read_text())
        assert saved["cohort"] == cohort
        metadata = saved["adapter"]
        assert metadata["archive_sha256"] == digest(args.archive)
        assert metadata["weights_sha256"] == digest(path / "adapter_model.safetensors")
    if not args.verify_only:
        result = evaluate(args, cases, path)
        suffix = "http-runtime" if args.http_only else "runtime"
        (args.out / f"{args.label}-{suffix}.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
