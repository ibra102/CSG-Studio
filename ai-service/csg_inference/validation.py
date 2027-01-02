import json
import subprocess
from threading import Event

from .config import SERVICE_DIR, Settings
from .errors import ServiceError, check_deadline
from .protocol import compact_json


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON property")
        result[key] = value
    return result


def _invalid_constant(_value):
    raise ValueError("Non-finite JSON constant")


def parse_plan(generated: str) -> dict:
    try:
        plan = json.loads(generated, object_pairs_hook=_unique_object, parse_constant=_invalid_constant)
        if not isinstance(plan, dict):
            raise ValueError("The plan must be an object")
        # Reject exponent overflow and unpaired Unicode surrogates before IPC or HTTP serialization.
        compact_json(plan).encode("utf-8")
        return plan
    except (ValueError, RecursionError) as exc:
        raise ServiceError(502, "invalid_model_output", "The model did not return a valid AIPlan.") from exc


class PlanValidator:
    def __init__(self, settings: Settings):
        self.command = [settings.node, str(SERVICE_DIR / "validate-plan.mts")]
        self.timeout = settings.validator_timeout_seconds

    def validate(self, plan: dict, scene: dict, deadline: float, cancelled: Event) -> None:
        remaining = check_deadline(deadline, cancelled)
        scoped_scene = {"objects": [{"id": item["id"]} for item in scene["objects"]]}
        try:
            completed = subprocess.run(
                self.command, input=compact_json({"plan": plan, "scene": scoped_scene}).encode("utf-8"),
                capture_output=True, check=True, timeout=min(self.timeout, remaining),
            )
        except (OSError, subprocess.SubprocessError) as exc:
            check_deadline(deadline, cancelled)
            raise ServiceError(503, "validator_unavailable", "The TypeScript AIPlan validator is unavailable.") from exc
        check_deadline(deadline, cancelled)
        if completed.stdout == b"invalid\n":
            raise ServiceError(502, "invalid_model_output", "The model did not return a valid AIPlan.")
        if completed.stdout != b"valid\n":
            raise ServiceError(503, "validator_unavailable", "The TypeScript AIPlan validator is unavailable.")
