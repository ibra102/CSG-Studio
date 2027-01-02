import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .protocol import MAX_GENERATION_TOKENS

SERVICE_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseModel):
    adapter_path: Path | None = None
    device: Literal["cpu", "cuda", "auto"] = "cpu"
    precision: Literal["auto", "float32", "bfloat16", "float16"] = "auto"
    loading: Literal["standard", "4bit", "8bit"] = "standard"
    allow_download: bool = False
    cpu_threads: int = Field(default=4, ge=1)
    timeout_seconds: float = Field(default=120, gt=0, allow_inf_nan=False)
    validator_timeout_seconds: float = Field(default=5, gt=0, allow_inf_nan=False)
    max_new_tokens: int = Field(default=MAX_GENERATION_TOKENS, ge=1, le=MAX_GENERATION_TOKENS)
    node: str = "node"

    @classmethod
    def from_env(cls):
        values = {}
        for field in cls.model_fields:
            value = os.environ.get(f"CSG_AI_{field.upper()}")
            if value is not None and value != "":
                values[field] = value
        return cls.model_validate(values)
