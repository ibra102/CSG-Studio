"""Evidence-based failure tags. A factor-of-two is evidence, not a causal diagnosis."""
import math
import re

TRANSFORMS = {"translate", "rotate", "scale", "resetRotation"}


def commands(plan):
    if isinstance(plan, dict) and isinstance(plan.get("steps"), list):
        return [s for s in plan["steps"] if isinstance(s, dict)]
    return []


def signatures(steps):
    aliases = {}
    result = []
    for i, step in enumerate(steps):
        command = {}
        for key, value in step.items():
            if key in ("id", "a", "b") and isinstance(value, str) and value.startswith("$"):
                command[key] = aliases.get(value, value)
            elif key != "as":
                command[key] = value
        result.append(command)
        if isinstance(step.get("as"), str):
            aliases["$" + step["as"]] = f"$step-{i}"
    return result


def explicit_transform_match(row):
    """Check specifically requested transforms even when a symmetric mesh hides a wrong command."""
    if row["family"] not in {"translate", "rotate", "scale", "existingObject"}:
        return None
    expected = commands(row["output"])
    actual = commands(row["plan"])
    kind = expected[-1]["type"]
    targets = [s for s in actual if s.get("type") in TRANSFORMS]
    if len(targets) != 1 or targets[0]["type"] != kind:
        return False
    gold, candidate = expected[-1], targets[0]
    fields = {"translate": ("offset", "unit"), "rotate": ("axis", "angle", "unit"), "scale": ("factors",)}[kind]
    if kind == "scale" and gold.get("anchor", "center") != candidate.get("anchor", "center"):
        return False
    if row["family"] == "existingObject" and gold["id"] != candidate["id"]:
        return False
    return all(gold.get(key) == candidate.get(key) for key in fields)


def differences(expected, actual):
    gold, predicted = map(signatures, (commands(expected), commands(actual)))
    evidence = {}

    def add(tag, detail):
        evidence.setdefault(tag, []).append(detail)

    types = [s.get("type") for s in gold]
    got = [s.get("type") for s in predicted]
    for tag, subset in (("primitive_selection", {"create"}), ("transformation", TRANSFORMS),
                        ("boolean_operation", {"boolean"})):
        def selected(sequence):
            return [(i, t) for i, t in enumerate(sequence) if isinstance(t, str) and t in subset]
        if selected(types) != selected(got):
            add(tag, "Command count or order differs from the reference")

    for i, (a, b) in enumerate(zip(gold, predicted), 1):
        if a.get("type") != b.get("type"):
            continue
        kind = a.get("type")

        def check(container, compared, key):
            x, y = container.get(key), compared.get(key)
            if x == y:
                return
            detail = f"Step {i} {key}: expected {x!r}, got {y!r}"
            if key == "radius" and type(y) in (int, float) and x > 0 and 0 < y <= 1_000_000 and (
                math.isclose(x, y * 2, rel_tol=1e-8) or math.isclose(y, x * 2, rel_tol=1e-8)
            ):
                add("radius_vs_diameter", detail)
            elif key == "axis":
                add("axis_interpretation", detail)
            elif key in ("id", "a", "b"):
                add("object_reference", detail)
            else:
                add("numerical_interpretation", detail)

        if kind == "create" and isinstance(b.get("primitive"), dict):
            x, y = a["primitive"], b["primitive"]
            if x["kind"] != y.get("kind"):
                add("primitive_selection", f"Step {i}: {x['kind']} versus {y.get('kind')!r}")
            else:
                for key in x.keys() - {"kind"}:
                    if key == "radius" and "radius" not in y and type(y.get("diameter")) in (float, int):
                        add("radius_vs_diameter", f"Step {i}: used diameter field where radius is required")
                    check(x, y, key)
        if isinstance(kind, str) and kind in TRANSFORMS:
            for key in ("axis", "angle", "offset", "factors", "id"):
                if key in a:
                    check(a, b, key)
            if any(a.get(k) != b.get(k) for k in ("unit", "anchor", "angle", "offset", "factors", "axis")):
                add("transformation", f"Step {i}: transformation parameters differ")
            for field in ("offset", "factors"):
                x, y = a.get(field), b.get(field)
                if isinstance(x, list) and isinstance(y, list) and x != y and all(type(n) in (int, float) for n in y) and sorted(x) == sorted(y):
                    add("axis_interpretation", f"Step {i}: {field} components appear permuted")
        if kind == "boolean":
            if a.get("operation") != b.get("operation") or (a.get("operation") == "difference" and
                [a.get("a"), a.get("b")] != [b.get("a"), b.get("b")]):
                add("boolean_operation", f"Step {i}: operation or ordered difference operands differ")
            if a.get("operation") == "difference" or sorted(map(repr, (a.get("a"), a.get("b")))) != sorted(map(repr, (b.get("a"), b.get("b")))):
                for key in ("a", "b"):
                    check(a, b, key)
    return evidence


def classify(row, semantic):
    if semantic is True:
        return {}
    expected = row["output"]["status"]
    candidate = row.get("candidate")
    got = candidate.get("status") if isinstance(candidate, dict) else None
    findings = {}

    def add(tag, detail):
        findings.setdefault(tag, []).append(detail)

    if row.get("generationError"):
        add("generation_error", row["generationError"])
    elif row.get("parseError"):
        add("invalid_json", row["parseError"])
    elif row.get("schemaError"):
        message = row["schemaError"]
        add("schema", message)
        if re.search(r"alias|absent from the supplied scene", message, re.I):
            add("object_reference", message)

    error = row.get("executionError")
    if error:
        add("execution", error["message"])
        if "no longer exists" in error["message"].lower():
            add("object_reference", error["message"])

    if semantic is None:
        add("needs_dialogue_review", "Reference status matches; judge the missing detail or unsupported reason")
    else:
        if expected == "clarify" or got == "clarify":
            add("clarification", "Dialogue status or substance differs")
        if expected == "unsupported" or got == "unsupported":
            add("unsupported_operation", "Unsupported-operation status or reason differs")
        if expected == got == "ok":
            for name, evidence in differences(row["output"], candidate).items():
                findings.setdefault(name, []).extend(evidence)
        if not findings:
            add("unclassified", "Semantic mismatch without a reliable structural diagnostic")
    return findings
