"""Pinned evaluation cohort and read-only training-language audit."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "datasets"
EN_SHA = "91e8bbd2ecd5a6094072059fc48c0ec4324b0361ac6e9eb2511a57211fe48312"
AR_SHA = "0a1f898f6df18f3c8db101daabef4389209e67a2d6759912cf033a662b7e3e06"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def rows(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def write_json(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")


def write_jsonl(path, values):
    with path.open("x", encoding="utf-8") as stream:
        for value in values:
            print(dump(value), file=stream)


def normalized(text):
    return " ".join("".join(c for c in unicodedata.normalize("NFKC", text.casefold())
                            if unicodedata.category(c) != "Mn" and c != "ـ").split())


def family(row):
    output = row["output"]
    if output["status"] != "ok":
        return output["status"]
    if row["scene"]["objects"]:
        return "existingObject"
    steps = output["steps"]
    operations = [step["operation"] for step in steps if step["type"] == "boolean"]
    primitives = [step["primitive"]["kind"] for step in steps if step["type"] == "create"]
    if not operations:
        return primitives[0] if len(steps) == 1 else steps[-1]["type"]
    if len(operations) > 1:
        return "multiStepMount" if "union" in operations else "plateWithHoles"
    if primitives == ["cylinder", "cylinder"]:
        return "hollowCylinder"
    if primitives == ["cuboid", "cylinder"]:
        return "drilledBlock"
    return operations[0]


def build_full(arabic_path):
    en_path = DATA / "ai/test.jsonl"
    checks = {"en": digest(en_path), "ar": digest(arabic_path)}
    require(checks == {"en": EN_SHA, "ar": AR_SHA}, "Held-out source SHA-256 mismatch")
    english, arabic = rows(en_path), rows(arabic_path)
    require((len(english), len(arabic)) == (150, 60), "Unexpected held-out counts")
    expected = json.loads((DATA / "ai/manifest.json").read_text())["familyCounts"]
    require(Counter(map(family, english)) == {k: v["test"] for k, v in expected.items()},
            "Inferred English family totals differ from the original manifest")
    cases = [dict(row, case_id=f"en-{i:03}", language="en", test_line=i, family=family(row))
             for i, row in enumerate(english, 1)]
    seen = set()
    for i, row in enumerate(arabic, 1):
        index = row["source_test_index"]
        require(type(index) is int and 0 <= index < len(english) and index not in seen, "Invalid Arabic source index")
        seen.add(index)
        en = english[index]
        require((row["english_instruction"], row["scene"], row["english_output"]) ==
                (en["instruction"], en["scene"], en["output"]), f"Arabic source link mismatch at row {i}")
        require(en["output"]["status"] == row["output"]["status"] and
                (row["output"]["status"] != "ok" or en["output"] == row["output"]),
                f"Arabic reference mismatch at row {i}")
        cases.append({**{k: row[k] for k in ("instruction", "scene", "output")},
                      "case_id": f"ar-{i:03}", "language": "ar", "arabic_line": i,
                      "test_line": index + 1, "family": family(en), "dialect": row["dialect"]})

    train = [row for split in ("train", "validation") for row in rows(DATA / f"ai-bilingual/{split}.jsonl")]
    prompts = {normalized(row["instruction"]) for row in train}
    designs = {canonical([row["scene"], row["output"]]) for row in train if row["output"]["status"] == "ok"}
    # The source generator's split is authoritative. Record exact cross-split collisions as audit signals.
    audit = {"normalized_prompt_collisions": [], "exact_executable_scene_plan_collisions": []}
    for row in cases:
        if normalized(row["instruction"]) in prompts:
            audit["normalized_prompt_collisions"].append(row["case_id"])
        if row["output"]["status"] == "ok" and canonical([row["scene"], row["output"]]) in designs:
            audit["exact_executable_scene_plan_collisions"].append(row["case_id"])
    return cases, {"source_sha256": checks, "split_audit": audit}


EXPRESSIONS = {
    "msa_half_diameter": r"(?<!\w)[وف]?[بلك]?نصف\s+(?:ال)?قطر(?:ها|ه|هما)?(?!\w)",
    "palestinian_half_diameter": r"(?<!\w)[وف]?[بلك]?نص\s+(?:ال)?قطر(?:ها|ه|هما)?(?!\w)",
    "diameter_without_half": r"(?<!\w)[وف]?[بلك]?(?:ال)?قطر(?:ها|ه|هما)?(?!\w)",
}


def coverage_audit(arabic_path):
    def count(entries):
        by_form = {}
        for name, pattern in EXPRESSIONS.items():
            matched = []
            for line, entry, kind, dialect in entries:
                instruction = normalized(entry["instruction"])
                if name == "diameter_without_half":
                    for half in ("msa_half_diameter", "palestinian_half_diameter"):
                        instruction = re.sub(EXPRESSIONS[half], " ", instruction)
                if re.search(pattern, instruction):
                    matched.append((line, entry, kind, dialect))
            by_form[name] = {
                "records": len(matched),
                "by_family": dict(sorted(Counter(kind for _, _, kind, _ in matched).items())),
                "by_dialect": dict(sorted(Counter(dialect for _, _, _, dialect in matched).items())),
                "examples": [{"line": line, "instruction": entry["instruction"]} for line, entry, _, _ in matched[:3]],
            }
        return by_form

    result = {}
    for split in ("train", "validation"):
        path = DATA / f"ai-bilingual/{split}.jsonl"
        bilingual = rows(path)
        english = rows(DATA / f"ai/{split}.jsonl")
        require(len(bilingual) == 2 * len(english) and bilingual[::2] == english,
                f"Unexpected bilingual pairing in {split}")
        # Alternating Arabic register follows arabicStyle(index) in the training generator.
        entries = [(i * 2 + 2, ar, family(en), "msa" if i % 2 == 0 else "pal")
                   for i, (en, ar) in enumerate(zip(english, bilingual[1::2], strict=True))]
        result[split] = {"sha256": digest(path), "arabic_records": len(entries), "expressions": count(entries)}
    cases, _ = build_full(arabic_path)
    entries = [(r["arabic_line"], r, r["family"], r["dialect"]) for r in cases if r["language"] == "ar"]
    result["arabic_benchmark"] = {"sha256": digest(arabic_path), "arabic_records": len(entries),
                                  "expressions": count(entries)}
    return result
