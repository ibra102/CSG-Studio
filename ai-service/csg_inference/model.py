import json
from importlib.util import find_spec
from pathlib import Path
from threading import Event
from time import monotonic
from typing import Protocol

from .config import Settings
from .errors import ServiceError, check_deadline
from .protocol import (
    BASE_MODEL, BASE_REVISION, EOS_TOKEN_ID, PAD_TOKEN_ID, MAX_TRAINING_TOKENS,
    PROTOCOL, PROMPT_TEMPLATE,
)


class Generator(Protocol):
    def generate(self, prompt: str, deadline: float, cancelled: Event) -> str: ...


class ModelLoadError(Exception):
    pass


def checked_adapter(path: Path | None) -> Path:
    if path is None or not path.is_dir():
        raise ModelLoadError("Set CSG_AI_ADAPTER_PATH to an extracted local training adapter.")
    for filename in ("adapter_model.safetensors", "tokenizer.json", "tokenizer_config.json"):
        if not (path / filename).is_file():
            raise ModelLoadError(f"The local adapter is missing {filename}.")

    try:
        adapter = json.loads((path / "adapter_config.json").read_text(encoding="utf-8"))
        metadata = json.loads((path / "csg_training_metadata.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ModelLoadError("The local adapter must include readable config and training metadata.") from exc

    expected_adapter = {
        "base_model_name_or_path": BASE_MODEL, "peft_type": "LORA", "task_type": "CAUSAL_LM",
    }
    expected_metadata = {
        "model_id": BASE_MODEL, "base_revision": BASE_REVISION, "prompt_protocol": PROTOCOL,
        "prompt_template": PROMPT_TEMPLATE, "eos_token_id": EOS_TOKEN_ID, "pad_token_id": PAD_TOKEN_ID,
    }
    if not isinstance(adapter, dict) or any(
        adapter.get(key) != value for key, value in expected_adapter.items()
    ) or adapter.get("revision") not in (None, BASE_REVISION):
        raise ModelLoadError("The adapter config does not match the pinned LoRA base model.")
    if not isinstance(metadata, dict) or any(
        metadata.get(key) != value for key, value in expected_metadata.items()
    ):
        raise ModelLoadError("The adapter metadata does not match the recorded training protocol.")
    return path.resolve()


class TransformersGenerator:
    def __init__(self, model, tokenizer, torch, stopping_criteria, device, max_new_tokens):
        self.model = model
        self.tokenizer = tokenizer
        self.torch = torch
        self.stopping_criteria = stopping_criteria
        self.device = device
        self.max_new_tokens = max_new_tokens

    def generate(self, prompt: str, deadline: float, cancelled: Event) -> str:
        check_deadline(deadline, cancelled)
        prompt_ids = self.tokenizer.encode(prompt, add_special_tokens=False)
        if len(prompt_ids) >= MAX_TRAINING_TOKENS:
            raise ServiceError(422, "prompt_too_long", "The scene and instruction exceed the prompt token limit.")

        class Deadline(self.stopping_criteria):
            def __call__(self, input_ids, scores, **kwargs):
                return cancelled.is_set() or monotonic() >= deadline

        input_ids = self.torch.tensor([prompt_ids], dtype=self.torch.long, device=self.device)
        attention_mask = self.torch.ones_like(input_ids)
        check_deadline(deadline, cancelled)
        with self.torch.inference_mode():
            generated = self.model.generate(
                input_ids=input_ids,
                attention_mask=attention_mask,
                do_sample=False,
                max_new_tokens=self.max_new_tokens,
                stopping_criteria=[Deadline()],
                eos_token_id=EOS_TOKEN_ID,
                pad_token_id=PAD_TOKEN_ID,
            )
        continuation = generated[0, len(prompt_ids):].tolist()
        check_deadline(deadline, cancelled)
        if EOS_TOKEN_ID in continuation:
            continuation = continuation[:continuation.index(EOS_TOKEN_ID)]
        return self.tokenizer.decode(continuation, skip_special_tokens=True)


def load_model(settings: Settings) -> Generator:
    adapter_path = checked_adapter(settings.adapter_path)
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, StoppingCriteria

    torch.set_num_threads(settings.cpu_threads)
    device = settings.device
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda" and not torch.cuda.is_available():
        raise ModelLoadError("CUDA was selected but is unavailable in this PyTorch runtime.")

    precision = settings.precision
    if precision == "auto":
        precision = "float32" if device == "cpu" else "float16"
    if device == "cpu" and precision == "float16":
        raise ModelLoadError("Use float32 or bfloat16 for CPU inference.")
    if device == "cuda" and precision == "bfloat16" and not torch.cuda.is_bf16_supported():
        raise ModelLoadError("This CUDA device does not support bfloat16.")
    dtype = getattr(torch, precision)

    options = {}
    if settings.loading != "standard":
        if device != "cuda":
            raise ModelLoadError("The 4bit and 8bit loading strategies require CUDA.")
        if find_spec("bitsandbytes") is None:
            raise ModelLoadError("Install bitsandbytes to use a quantized loading strategy.")
        if settings.loading == "4bit":
            options["quantization_config"] = BitsAndBytesConfig(
                load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                bnb_4bit_compute_dtype=dtype,
            )
        else:
            options["quantization_config"] = BitsAndBytesConfig(load_in_8bit=True)

    tokenizer = AutoTokenizer.from_pretrained(
        str(adapter_path), local_files_only=True, trust_remote_code=False,
    )
    if (tokenizer.eos_token_id, tokenizer.pad_token_id) != (EOS_TOKEN_ID, PAD_TOKEN_ID):
        raise ModelLoadError("The tokenizer special tokens differ from the training tokenizer.")
    device_map = {"": device}
    base = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL, revision=BASE_REVISION, local_files_only=not settings.allow_download,
        trust_remote_code=False, use_safetensors=True, dtype=dtype, device_map=device_map, **options,
    )
    # Keep PEFT from replacing the base model's device placement with automatic disk offload.
    model = PeftModel.from_pretrained(
        base, str(adapter_path), is_trainable=False, local_files_only=True, device_map=device_map,
    )
    model.eval()
    return TransformersGenerator(model, tokenizer, torch, StoppingCriteria, device, settings.max_new_tokens)
