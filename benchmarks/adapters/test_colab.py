"""Local packaging and recovery tests for the label-free notebook workflow."""
from argparse import Namespace
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

from cohort import build_full, dump, rows
from colab.build import BUNDLE, BUNDLE_NAME, NOTEBOOK_NAME, SOURCE, build
from colab_runner import ARCHIVES, run_both
from full import generate, prediction_checkpoint, prepare, repair_checkpoint, score


class RecoveryTests(unittest.TestCase):
    def test_torn_suffix_recovery_keeps_complete_rows(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "predictions.jsonl"
            path.write_bytes(b'{"case_id":"en-001"}\n{"torn":')
            completed, offset, newline = prediction_checkpoint(path)
            self.assertEqual(completed, [{"case_id": "en-001"}])
            repair_checkpoint(path, offset, newline)
            self.assertEqual(path.read_bytes(), b'{"case_id":"en-001"}\n')

    def test_complete_final_record_without_newline_is_kept(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "predictions.jsonl"
            path.write_bytes(b'{"case_id":"en-001"}')
            completed, offset, newline = prediction_checkpoint(path)
            self.assertEqual(completed, [{"case_id": "en-001"}])
            repair_checkpoint(path, offset, newline)
            self.assertEqual(path.read_bytes(), b'{"case_id":"en-001"}\n')

    def test_refuses_corrupt_complete_record(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "predictions.jsonl"
            path.write_bytes(b'{"torn":\n{"case_id":"en-002"}\n')
            with self.assertRaisesRegex(ValueError, "Corrupt complete prediction record"):
                prediction_checkpoint(path)


@unittest.skipUnless(os.getenv("CSG_EVAL_ARABIC") and os.getenv("CSG_ADAPTER_ARCHIVES"),
                     "requires the original benchmark and adapter ZIPs")
class ColabRoundTripTests(unittest.TestCase):
    def test_upload_resume_download_and_real_local_score(self):
        arabic = Path(os.environ["CSG_EVAL_ARABIC"])
        archives = Path(os.environ["CSG_ADAPTER_ARCHIVES"])
        cases, _ = build_full(arabic)
        reference = {case["instruction"]: case["output"] for case in cases}
        with TemporaryDirectory() as temp:
            root = Path(temp)
            payload, local, extracted = root / "payload", root / "labels", root / "extracted"
            build(arabic, payload)
            notebook = json.loads((payload / NOTEBOOK_NAME).read_text())
            self.assertEqual(notebook["metadata"]["colab"]["gpuType"], "T4")
            for code in (c for c in notebook["cells"] if c["cell_type"] == "code"):
                compile("".join(code["source"]), "notebook", "exec")
            with ZipFile(payload / BUNDLE_NAME) as archive:
                self.assertEqual(set(archive.namelist()), set(SOURCE + BUNDLE) | {"SHA256SUMS.json"})
                checksums = json.loads(archive.read("SHA256SUMS.json"))
                self.assertEqual(set(checksums), set(SOURCE + BUNDLE))
                for name, expected in checksums.items():
                    self.assertEqual(hashlib.sha256(archive.read(name)).hexdigest(), expected)
                archive.extractall(extracted)
            subprocess.run(
                [sys.executable, str(extracted / "benchmarks/adapters/colab_runner.py"), "--help"],
                cwd=extracted, env={**os.environ, "PYTHONPATH": str(extracted / "ai-service")},
                check=True, capture_output=True,
            )
            bundle = extracted / "bundle"
            requests = rows(bundle / "requests.jsonl")
            self.assertEqual(len(requests), 210)
            self.assertFalse((bundle / "cases.jsonl").exists())
            self.assertTrue(all(set(r) == {"case_id", "scene", "instruction", "prompt_sha256"} for r in requests))
            prepare(Namespace(arabic=arabic, bundle=local, device="cuda", precision="float16",
                              loading="4bit", max_new_tokens=512))
            self.assertEqual((local / "manifest.json").read_bytes(), (bundle / "manifest.json").read_bytes())

            calls = {label: [] for label in ARCHIVES}
            interrupted = False

            def launch(command, check):
                nonlocal interrupted
                self.assertEqual(command[2], "generate")
                label = command[4]
                output = Path(command[6])
                generator = Mock(device="cuda")
                generator.torch.version.cuda = "fixture"
                generator.torch.cuda.get_device_name.return_value = "T4 fixture"
                generator.torch.cuda.max_memory_allocated.return_value = 100_000

                def prediction(prompt, deadline, cancelled):
                    nonlocal interrupted
                    instruction = prompt.split("\nRequest: ", 1)[1].rsplit("\n\n### Response:", 1)[0]
                    if label == "english" and len(calls[label]) == 3 and not interrupted:
                        interrupted = True
                        with (output / "predictions.jsonl").open("ab") as stream:
                            stream.write(b'{"case_id":"torn')
                        raise RuntimeError("simulated Colab disconnect")
                    calls[label].append(instruction)
                    return dump(reference[instruction])

                generator.generate.side_effect = prediction
                reference_path = (Path(command[command.index("--reference-run") + 1])
                                  if "--reference-run" in command else None)
                with patch("csg_inference.model.load_model", return_value=generator), \
                     patch("full.importlib.metadata.version", return_value="fixture"):
                    generate(Namespace(bundle=Path(command[3]), label=label, adapter=Path(command[5]),
                                       output=output, allow_download=True, resume="--resume" in command,
                                       source_sha256=command[command.index("--source-sha256") + 1],
                                       reference_run=reference_path))
                return Mock(returncode=0)

            runs = root / "drive"
            with patch("colab_runner.subprocess.run", side_effect=launch) as subprocesses:
                with self.assertRaisesRegex(RuntimeError, "disconnect"):
                    run_both(bundle, archives, root / "scratch", runs)
                checkpoint = runs / "english/predictions.jsonl"
                self.assertTrue(checkpoint.read_bytes().endswith(b'{"case_id":"torn'))
                result_zip = run_both(bundle, archives, root / "scratch", runs)
                self.assertEqual(subprocesses.call_count, 3)
                run_both(bundle, archives, root / "scratch", runs)
                self.assertEqual(subprocesses.call_count, 3)
            for label in ARCHIVES:
                self.assertEqual(calls[label], [r["instruction"] for r in requests])
            with ZipFile(result_zip) as archive:
                self.assertEqual(set(archive.namelist()), {
                    "english/run.json", "english/predictions.jsonl", "bilingual/run.json", "bilingual/predictions.jsonl",
                })
                archive.extractall(root / "result")
            scored = root / "scored"
            score(Namespace(bundle=local, output=scored, runs=[root / "result/english", root / "result/bilingual"],
                            review=None))
            result = json.loads((scored / "metrics.json").read_text())
            self.assertTrue(result["matched_comparison"])
            self.assertEqual(len(rows(scored / "scored.jsonl")), 420)
            self.assertEqual(result["runs"][0]["memory"]["peak_cuda_allocated_bytes"], 100_000)


if __name__ == "__main__":
    unittest.main()
