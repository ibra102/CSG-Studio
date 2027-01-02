import json
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import patch

from fastapi.testclient import TestClient

from csg_inference.app import create_app
from csg_inference.config import SERVICE_DIR, Settings
from csg_inference.model import ModelLoadError, checked_adapter
from csg_inference.protocol import BASE_MODEL, BASE_REVISION, EOS_TOKEN_ID, PAD_TOKEN_ID, PROTOCOL, PROMPT_TEMPLATE

EMPTY = {"objects": [], "selection": [], "replay": []}
CUBE = {"type": "create", "primitive": {"kind": "cube", "size": 20}, "unit": "mm", "as": "cube"}
MOVE = {"type": "translate", "id": "$cube", "offset": [5, 0, 0], "unit": "mm"}
PLAN = {"status": "ok", "steps": [CUBE, MOVE]}
GOLDEN_PROTOCOL = (
    "You are CSG Studio's CAD planning model. Produce only one JSON AIPlan. "
    "Use the supplied scene and the user's request. Coordinates are right-handed XYZ, +Y is up; "
    "width=X, height=Y, depth=Z. Primitives are centered at the origin, cylinders have axis Y. "
    "Use millimeters and degrees. "
    "An executable response has status ok and a nonempty steps array of CAD commands. "
    "Create/boolean may bind an as alias; refer to it with $alias in later steps. "
    "Use literal object IDs only if present in the scene. "
    "If information is essential and missing, return status clarify and a question. "
    "For unsupported geometry operations return status unsupported and a reason."
)


class MockModel:
    def __init__(self, response=PLAN):
        self.response = response
        self.prompts = []

    def generate(self, prompt, deadline, cancelled):
        self.prompts.append(prompt)
        return self.response if isinstance(self.response, str) else json.dumps(self.response, ensure_ascii=False)


def post(client, instruction="Create a 20 mm cube and move it 5 mm along +X.", scene=EMPTY):
    return client.post("/v1/plan", json={"instruction": instruction, "scene": scene})


def await_readiness(client, expected="ready"):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        response = client.get("/health/ready")
        if response.json()["status"] == expected:
            return response
        if response.json()["status"] == "failed":
            raise AssertionError(response.json())
        time.sleep(0.01)
    raise AssertionError("Readiness did not reach " + expected)


class ServiceTests(unittest.TestCase):
    def test_exact_prompt_and_one_load_for_both_languages(self):
        model = MockModel()
        calls = []

        def loader(settings):
            calls.append(settings.adapter_path)
            return model

        scene = {"selection": ["c1"], "objects": [{"id": "c1", "name": "أسطوانة"}], "replay": []}
        english = "Create a 20 mm cube and move it 5 mm along +X."
        arabic = "أنشئ مكعبًا بطول ضلع ٢٠ mm وحرّكه ٥ mm على محور +X."
        with TestClient(create_app(Settings(adapter_path=Path("/adapter")), loader)) as client:
            self.assertEqual(await_readiness(client).status_code, 200)
            for instruction in (english, arabic):
                response = post(client, " " + instruction + "\n", scene)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), PLAN)
        self.assertEqual(calls, [Path("/adapter")])
        for prompt, instruction in zip(model.prompts, (english, arabic), strict=True):
            self.assertEqual(prompt, (
                f"### Instruction:\n{GOLDEN_PROTOCOL}\n"
                'Scene: {"selection":["c1"],"objects":[{"id":"c1","name":"أسطوانة"}],"replay":[]}\n'
                f"Request: {instruction}\n\n### Response:\n"
            ))

    def test_valid_plan_can_be_executed_by_typescript(self):
        with TestClient(create_app(Settings(), lambda _: MockModel())) as client:
            await_readiness(client)
            response = post(client)
        self.assertEqual(response.status_code, 200)
        code = """
import {readFileSync} from 'node:fs';
import {createAIScene, executeAIPlan} from './src/ai/execute.ts';
const result = executeAIPlan(JSON.parse(readFileSync(0, 'utf8')), createAIScene());
if (!result.ok || result.status !== 'executed') throw new Error(JSON.stringify(result));
const [object] = result.scene.objects;
if (object.volume !== 8000 || object.preview.bounds.min[0] !== -5) throw new Error('Wrong cube');
"""
        subprocess.run(
            ["node", "--input-type=module", "-e", code], check=True,
            input=response.content, cwd=SERVICE_DIR.parent, timeout=10,
        )

    def test_scene_references_and_localized_nonexecuting_plans(self):
        model = MockModel()
        with TestClient(create_app(Settings(), lambda _: model)) as client:
            await_readiness(client)
            for plan in [
                {"status": "clarify", "question": "ما طول الضلع؟"},
                {"status": "unsupported", "reason": "عملية التدوير حول مسار غير مدعومة."},
            ]:
                model.response = plan
                self.assertEqual(post(client, "شو الأبعاد؟").json(), plan)
            model.response = {"status": "ok", "steps": [{"type": "delete", "id": "c1"}]}
            self.assertEqual(post(client).status_code, 502)
            self.assertEqual(post(client, scene={**EMPTY, "objects": [{"id": "c1"}]}).json(), model.response)

    def test_rejects_invalid_or_executable_text_without_echo(self):
        model = MockModel()
        with TestClient(create_app(Settings(), lambda _: model)) as client:
            await_readiness(client)
            for output in [
                'import os; os.system("echo never")', 'null', '[]', '{"status":"other"}',
                '{"status":"clarify","status":"unsupported","reason":"private"}',
                '{"status":"clarify","question":"private"} {}',
                '```json\n{"status":"clarify","question":"private"}\n```',
                '{"status":"clarify","question":"private","reason":"extra"}',
                '{"status":"clarify","question":"\\ud800"}',
                '{"status":"ok","steps":[]}',
                '{"status":"ok","steps":[{"type":"rotate","id":"$missing","angle":0,"axis":"x","unit":"deg"}]}',
                '{"status":"ok","steps":[{"type":"create","primitive":{"kind":"cube","size":NaN},"unit":"mm"}]}',
                '{"status":"ok","steps":[{"type":"create","primitive":{"kind":"cube","size":1e999},"unit":"mm"}]}',
                '{"status":"ok","steps":[{"type":"create","primitive":{"kind":"cube","size":0},"unit":"mm"}]}',
            ]:
                with self.subTest(output=output):
                    model.response = output
                    response = post(client)
                    self.assertEqual(response.status_code, 502)
                    self.assertEqual(response.json()["error"]["code"], "invalid_model_output")
                    self.assertNotIn("private", response.text)

    def test_invalid_request_returns_structured_error(self):
        model = MockModel()
        with TestClient(create_app(Settings(), lambda _: model)) as client:
            await_readiness(client)
            for body in [
                {"instruction": " ", "scene": EMPTY},
                {"instruction": 42, "scene": EMPTY},
                {"instruction": "x", "scene": {}},
                {"instruction": "x", "scene": EMPTY, "language": "ar"},
                {"instruction": "x", "scene": {**EMPTY, "selection": ["missing"]}},
                {"instruction": "x", "scene": {**EMPTY, "objects": [{"id": "same"}, {"id": "same"}]}},
            ]:
                response = client.post("/v1/plan", json=body)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["error"]["code"], "invalid_request")
            response = client.post("/v1/plan", content='{"instruction":', headers={"content-type": "application/json"})
            self.assertEqual(response.json()["error"]["code"], "invalid_request")
            response = post(client, scene={**EMPTY, "objects": [{"id": "c1", "name": "x" * 140_000}]})
            self.assertEqual(response.json()["error"]["code"], "prompt_too_long")
        self.assertEqual(model.prompts, [])

    def test_readiness_during_load_and_after_failure(self):
        release = Event()

        def unavailable(_settings):
            release.wait(5)
            raise ModelLoadError("Missing local adapter.")

        with TestClient(create_app(Settings(), unavailable)) as client:
            try:
                self.assertEqual(client.get("/health/live").json(), {"status": "alive"})
                self.assertEqual(client.get("/health/ready").json(), {"status": "loading", "code": "model_loading"})
                self.assertEqual(post(client).status_code, 503)
            finally:
                release.set()
            response = await_readiness(client, "failed")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["code"], "model_load_failed")

    def test_missing_node_validator_keeps_service_unready(self):
        def unexpected_load(_settings):
            self.fail("Model load attempted without a working validator")

        with TestClient(create_app(Settings(node="/missing/csg-node"), unexpected_load)) as client:
            response = await_readiness(client, "failed")
            self.assertEqual(response.json()["code"], "validator_unavailable")

    def test_timeout_and_busy_until_native_work_releases_the_slot(self):
        release = Event()
        cancelled = Event()

        class BlockingModel(MockModel):
            def generate(self, prompt, deadline, stop):
                if "long request" in prompt:
                    if stop.wait(4):
                        cancelled.set()
                    release.wait(5)
                return super().generate(prompt, deadline, stop)

        with TestClient(create_app(Settings(timeout_seconds=0.5), lambda _: BlockingModel())) as client:
            await_readiness(client)
            try:
                response = post(client, "long request")
                self.assertEqual(response.status_code, 504)
                self.assertEqual(response.json()["error"]["code"], "generation_timeout")
                self.assertTrue(cancelled.wait(1))
                busy = post(client)
                self.assertEqual(busy.status_code, 503)
                self.assertEqual(busy.json()["error"]["code"], "model_busy")
                self.assertEqual(client.get("/health/live").status_code, 200)
            finally:
                release.set()
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                response = post(client)
                if response.status_code == 200:
                    break
                self.assertEqual(response.json()["error"]["code"], "model_busy")
                time.sleep(0.01)
            self.assertEqual(response.json(), PLAN)

    def test_adapter_switch_and_training_protocol_guard(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            metadata = {
                "model_id": BASE_MODEL, "base_revision": BASE_REVISION, "prompt_protocol": PROTOCOL,
                "prompt_template": PROMPT_TEMPLATE, "eos_token_id": EOS_TOKEN_ID, "pad_token_id": PAD_TOKEN_ID,
            }
            for label in ("english", "bilingual"):
                path = root / label
                path.mkdir()
                (path / "adapter_model.safetensors").touch()
                (path / "tokenizer.json").touch()
                (path / "tokenizer_config.json").touch()
                (path / "adapter_config.json").write_text(json.dumps({
                    "base_model_name_or_path": BASE_MODEL, "peft_type": "LORA", "task_type": "CAUSAL_LM",
                }))
                (path / "csg_training_metadata.json").write_text(json.dumps(metadata))
                with patch.dict(os.environ, {"CSG_AI_ADAPTER_PATH": str(path)}, clear=True):
                    self.assertEqual(checked_adapter(Settings.from_env().adapter_path), path.resolve())
            (path / "csg_training_metadata.json").write_text(json.dumps({**metadata, "prompt_template": "different"}))
            with self.assertRaises(ModelLoadError):
                checked_adapter(path)
