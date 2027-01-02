"""Generate comparable metric totals and a case-level CSV from scored replays."""
import argparse
from collections import defaultdict
import csv
import json
from pathlib import Path


def rate(rows, condition):
    return {"passed": sum(bool(condition(row)) for row in rows), "total": len(rows)}


def metrics(rows):
    executable = [r for r in rows if r["output"]["status"] == "ok"]
    clarify = [r for r in rows if r["output"]["status"] == "clarify"]
    unsupported = [r for r in rows if r["output"]["status"] == "unsupported"]
    emitted = [r for r in rows if (r["plan"] or {}).get("status") == "ok"]
    batches = {r["batch"]: r["batch_seconds"] for r in rows}
    return {
        "schema_validity": rate(rows, lambda r: r["schemaValid"]),
        "task_accuracy": rate(rows, lambda r: r["visibleMeshMatch"] if r["output"]["status"] == "ok" else r["content_correct"]),
        "status_accuracy": rate(rows, lambda r: r["statusMatch"]),
        "executable_instruction_accuracy": rate(executable, lambda r: r["visibleMeshMatch"]),
        "full_scene_geometry_match": rate(executable, lambda r: r["meshMatch"]),
        "expected_cad_execution": rate(executable, lambda r: r["executed"]),
        "generated_plan_execution": rate(emitted, lambda r: r["executed"]),
        "clarification_status_accuracy": rate(clarify, lambda r: r["statusMatch"]),
        "clarification_content_accuracy": rate(clarify, lambda r: r["content_correct"]),
        "unsupported_detection": rate(unsupported, lambda r: r["statusMatch"]),
        "unsupported_reason_accuracy": rate(unsupported, lambda r: r["content_correct"]),
        "dialogue_localization": rate(clarify + unsupported, lambda r: r["localized"]),
        "exact_plan_match": rate(rows, lambda r: r["plan"] == r["output"]),
        "seconds_in_batches_with_these_rows": round(sum(batches.values()), 3),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--review", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    reviews = json.loads(args.review.read_text())
    by_adapter = {}
    all_rows = []
    for model in ("english", "bilingual"):
        lines = (args.directory / f"{model}-scored.jsonl").read_text().splitlines()
        rows = [json.loads(line) for line in lines]
        labels = defaultdict(list)
        for row in rows:
            if row["output"]["status"] != "ok":
                row.update(reviews[f"{model}:{row['language']}:{row['arabic_line']}"])
            row["adapter"] = model
            all_rows.append(row)
            labels[row["language"]].append(row)
        runtime = json.loads((args.directory / f"{model}-runtime.json").read_text())
        prior_rss = args.directory / f"{model}-initial-rss.txt"
        if prior_rss.exists():
            runtime["peak_rss_kib"] = max(runtime["peak_rss_kib"], int(prior_rss.read_text()))
        by_adapter[model] = {
            "combined": metrics(rows),
            **{key: metrics(value) for key, value in sorted(labels.items())},
            "runtime": runtime,
        }
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "metrics.json").write_text(json.dumps(by_adapter, indent=2, ensure_ascii=False) + "\n")
    columns = (
        "adapter", "language", "test_line", "arabic_line", "family", "instruction",
        "schemaValid", "statusMatch", "executed", "visibleMeshMatch", "meshMatch", "content_correct", "localized",
        "batch", "batch_seconds", "tokens", "error", "output", "plan", "raw",
        "goldScene", "predictedScene", "executionError",
    )
    with (args.output / "cases.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, columns)
        writer.writeheader()
        for row in all_rows:
            values = {key: row.get(key) for key in columns}
            for key in ("output", "plan", "goldScene", "predictedScene", "executionError"):
                values[key] = json.dumps(values[key], ensure_ascii=False, separators=(",", ":"))
            writer.writerow(values)


if __name__ == "__main__":
    main()
