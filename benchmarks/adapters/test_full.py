"""Run with PYTHONPATH=ai-service. Set CSG_EVAL_ARABIC for the full fixture replay."""
from argparse import Namespace
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from cohort import build_full, coverage_audit, digest, rows, write_json, write_jsonl
from failures import classify, differences
from full import ADAPTERS, TOKENIZER, generate, load_prediction_run, prepare, request, score


class FailureTests(unittest.TestCase):
    def test_radius_diameter_axis_and_reference_evidence(self):
        def plan(radius, axis, operation, target):
            return {"status": "ok", "steps": [
                {"type": "create", "primitive": {"kind": "cylinder", "radius": radius}},
                {"type": "rotate", "axis": axis, "id": target},
                {"type": "boolean", "operation": operation, "a": target, "b": "tool"},
            ]}
        tags = differences(plan(8, "y", "difference", "outer"), plan(4, "z", "union", "other"))
        self.assertEqual(set(tags), {"radius_vs_diameter", "axis_interpretation", "transformation",
                                     "object_reference", "boolean_operation"})

    def test_diagnostics_accept_invalid_plan_fields(self):
        row = {"output": {"status": "ok", "steps": [{"type": "boolean", "operation": "union", "a": "a", "b": "b"}]},
               "candidate": {"status": "ok", "steps": [{"type": "boolean", "operation": [], "a": {"bad": 0}, "b": []}]},
               "schemaError": "bad payload"}
        tags = classify(row, False)
        self.assertIn("schema", tags)
        self.assertIn("boolean_operation", tags)

    def test_distinct_dialogue_and_geometry_failures(self):
        for label, tag in (("clarify", "clarification"), ("unsupported", "unsupported_operation")):
            row = {"output": {"status": label}, "candidate": {"status": "ok"}}
            self.assertIn(tag, classify(row, False))
            self.assertEqual(set(classify(row, None)), {"needs_dialogue_review"})


@unittest.skipUnless(os.getenv("CSG_EVAL_ARABIC"), "requires the supplied held-out Arabic benchmark")
class FullReplayTests(unittest.TestCase):
    def test_generation_resume_exports_only_raw_outcomes(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            bundle, output, adapter = root / "bundle", root / "predictions", root / "adapter"
            prepare(Namespace(arabic=Path(os.environ["CSG_EVAL_ARABIC"]), bundle=bundle, device="cpu",
                              precision="bfloat16", loading="standard", max_new_tokens=512))
            adapter.mkdir()
            from full import digest as real_digest

            def fake_digest(path):
                return {
                    "adapter_model.safetensors": ADAPTERS["english"], "tokenizer.json": TOKENIZER,
                }[path.name] if path.parent == adapter else real_digest(path)

            model = Mock(device="cpu")
            model.torch.version.cuda = None
            model.generate.side_effect = ['{"status":"clarify","question":"Which size?"}', RuntimeError("interrupted")]
            args = Namespace(bundle=bundle, output=output, adapter=adapter, label="english",
                             allow_download=False, resume=False)
            with patch("full.digest", side_effect=fake_digest), \
                 patch("full.importlib.metadata.version", return_value="fixture"), \
                 patch("csg_inference.model.load_model", return_value=model):
                with self.assertRaisesRegex(RuntimeError, "interrupted"):
                    generate(args)
                self.assertEqual(len(rows(output / "predictions.jsonl")), 1)
                model.generate.side_effect = None
                model.generate.return_value = '{"status":"clarify","question":"Which size?"}'
                args.resume = True
                generate(args)
            generated = rows(output / "predictions.jsonl")
            self.assertEqual(len(generated), 210)
            self.assertTrue(all("plan" not in row and "output" not in row for row in generated))
            manifest = json.loads((bundle / "manifest.json").read_text())
            run, imported = load_prediction_run(bundle, manifest,
                                                  {x["case_id"]: x for x in rows(bundle / "cases.jsonl")}, output)
            self.assertEqual(len(imported), 210)
            self.assertTrue(run["resumed"])

    def test_complete_prediction_import_and_geometry_replay(self):
        arabic = Path(os.environ["CSG_EVAL_ARABIC"])
        cases, _ = build_full(arabic)
        self.assertEqual(len(cases), 210)
        self.assertEqual(coverage_audit(arabic)["train"]["expressions"]["palestinian_half_diameter"]["records"], 0)
        with TemporaryDirectory() as temp:
            root = Path(temp)
            bundle = root / "bundle"
            prepare(Namespace(arabic=arabic, bundle=bundle, device="cpu", precision="bfloat16", loading="standard",
                              max_new_tokens=512))
            manifest = json.loads((bundle / "manifest.json").read_text())
            self.assertNotIn("output", rows(bundle / "requests.jsonl")[0])
            dirs = []
            for label, weights in ADAPTERS.items():
                directory = root / label
                directory.mkdir()
                preds = directory / "predictions.jsonl"
                write_jsonl(preds, ({"case_id": case["case_id"], "prompt_sha256": request(case)["prompt_sha256"],
                                      "raw": json.dumps(case["output"])} for case in cases))
                write_json(directory / "run.json", {
                    "format": 1, "kind": "matched", "label": label, "weights_sha256": weights,
                    "manifest_sha256": digest(bundle / "manifest.json"), "predictions_sha256": digest(preds),
                    "settings": manifest["settings"], "runtime": {"test_fixture": True},
                })
                dirs.append(directory)
            output = root / "scored"
            score(Namespace(bundle=bundle, output=output, runs=dirs, review=None))
            result = json.loads((output / "metrics.json").read_text())
            self.assertTrue(result["matched_comparison"])
            self.assertEqual(len(rows(output / "scored.jsonl")), 420)
            for group in result["groups"]:
                self.assertEqual(group["semantic_accuracy"]["correct"], group["semantic_accuracy"]["total"])
            self.assertEqual((output / "dialogue-review-queue.jsonl").stat().st_size, 0)
            run_file = dirs[0] / "run.json"
            original = json.loads(run_file.read_text())
            run_file.write_text(json.dumps({**original, "runtime": {"test_fixture": False}}))
            with self.assertRaisesRegex(ValueError, "runtime provenance"):
                score(Namespace(bundle=bundle, output=root / "mismatch", runs=dirs, review=None))
            preds = dirs[0] / "predictions.jsonl"
            truncated = "\n".join(preds.read_text().splitlines()[:-1]) + "\n"
            preds.write_text(truncated)
            run_file.write_text(json.dumps({**original, "predictions_sha256": digest(preds)}))
            with self.assertRaisesRegex(ValueError, "Incomplete predictions"):
                load_prediction_run(bundle, manifest, {case["case_id"]: case for case in cases}, dirs[0])
            values = rows(preds)
            values[0]["prompt_sha256"] = "wrong-prompt"
            preds.write_text("\n".join(map(json.dumps, values)) + "\n")
            run_file.write_text(json.dumps({**original, "predictions_sha256": digest(preds)}))
            with self.assertRaisesRegex(ValueError, "Prompt hash differs"):
                load_prediction_run(bundle, manifest, {case["case_id"]: case for case in cases}, dirs[0])
