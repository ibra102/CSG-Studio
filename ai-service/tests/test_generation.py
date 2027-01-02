import sys
import unittest
from contextlib import nullcontext
from pathlib import Path
from threading import Event
from time import monotonic
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch

from csg_inference.config import Settings
from csg_inference.errors import ServiceError
from csg_inference.model import ModelLoadError, TransformersGenerator, load_model
from csg_inference.protocol import BASE_MODEL, BASE_REVISION, EOS_TOKEN_ID, MAX_TRAINING_TOKENS, PAD_TOKEN_ID


class StoppingCriteria:
    pass


class GenerationTests(unittest.TestCase):
    def setUp(self):
        self.model = MagicMock()
        self.tokenizer = Mock()
        self.torch = SimpleNamespace(
            tensor=Mock(return_value="input tensor"), long=object(), ones_like=Mock(return_value="mask"),
            inference_mode=nullcontext,
        )
        self.generator = TransformersGenerator(self.model, self.tokenizer, self.torch, StoppingCriteria, "cpu", 512)

    def test_training_tokenization_greedy_decode_and_cooperative_stop(self):
        self.tokenizer.encode.return_value = [1, 2]
        self.tokenizer.decode.return_value = '{}'
        self.model.generate.return_value.__getitem__.return_value.tolist.return_value = [3, EOS_TOKEN_ID, PAD_TOKEN_ID]
        stop = Event()
        self.assertEqual(self.generator.generate("prompt", monotonic() + 10, stop), '{}')
        self.tokenizer.encode.assert_called_once_with("prompt", add_special_tokens=False)
        self.torch.tensor.assert_called_once_with([[1, 2]], dtype=self.torch.long, device="cpu")
        self.model.generate.return_value.__getitem__.assert_called_once_with((0, slice(2, None)))
        self.tokenizer.decode.assert_called_once_with([3], skip_special_tokens=True)
        arguments = self.model.generate.call_args.kwargs.copy()
        criterion, = arguments.pop("stopping_criteria")
        self.assertEqual(arguments, {
            "input_ids": "input tensor", "attention_mask": "mask", "do_sample": False,
            "max_new_tokens": 512, "eos_token_id": EOS_TOKEN_ID, "pad_token_id": PAD_TOKEN_ID,
        })
        self.assertFalse(criterion(None, None))
        stop.set()
        self.assertTrue(criterion(None, None))

    def test_long_prompt_fails_without_truncation_or_generation(self):
        self.tokenizer.encode.return_value = [1] * MAX_TRAINING_TOKENS
        with self.assertRaises(ServiceError) as caught:
            self.generator.generate("long prompt", monotonic() + 10, Event())
        self.assertEqual(caught.exception.code, "prompt_too_long")
        self.model.generate.assert_not_called()


class LoadingTests(unittest.TestCase):
    def setUp(self):
        self.adapter = Path("/local-adapter")
        self.torch = SimpleNamespace(
            set_num_threads=Mock(), cuda=Mock(), float32=object(), float16=object(),
        )
        self.transformers = SimpleNamespace(
            AutoModelForCausalLM=Mock(), AutoTokenizer=Mock(), BitsAndBytesConfig=Mock(),
            StoppingCriteria=StoppingCriteria,
        )
        tokenizer = self.transformers.AutoTokenizer.from_pretrained.return_value
        tokenizer.eos_token_id, tokenizer.pad_token_id = EOS_TOKEN_ID, PAD_TOKEN_ID
        self.peft = SimpleNamespace(PeftModel=Mock())
        self.enterContext(patch.dict(sys.modules, {
            "torch": self.torch, "peft": self.peft, "transformers": self.transformers,
        }))
        self.enterContext(patch("csg_inference.model.checked_adapter", return_value=self.adapter))
        self.bitsandbytes = self.enterContext(patch("csg_inference.model.find_spec"))

    def test_default_cpu_load_pins_weights_and_skips_quantization(self):
        generator = load_model(Settings())
        base_loader = self.transformers.AutoModelForCausalLM.from_pretrained
        base_loader.assert_called_once_with(
            BASE_MODEL, revision=BASE_REVISION, local_files_only=True, trust_remote_code=False,
            use_safetensors=True, device_map={"": "cpu"}, dtype=self.torch.float32,
        )
        self.transformers.AutoTokenizer.from_pretrained.assert_called_once_with(
            str(self.adapter), local_files_only=True, trust_remote_code=False,
        )
        self.peft.PeftModel.from_pretrained.assert_called_once_with(
            base_loader.return_value, str(self.adapter), is_trainable=False, local_files_only=True, device_map={"": "cpu"},
        )
        self.peft.PeftModel.from_pretrained.return_value.eval.assert_called_once_with()
        self.assertEqual(generator.device, "cpu")
        self.bitsandbytes.assert_not_called()

    def test_optional_cuda_nf4_loading(self):
        self.torch.cuda.is_available.return_value = True
        generator = load_model(Settings(device="auto", loading="4bit", allow_download=True))
        self.assertEqual(generator.device, "cuda")
        self.bitsandbytes.assert_called_once_with("bitsandbytes")
        self.transformers.BitsAndBytesConfig.assert_called_once_with(
            load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=self.torch.float16,
        )
        options = self.transformers.AutoModelForCausalLM.from_pretrained.call_args.kwargs
        self.assertFalse(options["local_files_only"])
        self.assertEqual(options["device_map"], {"": "cuda"})
        self.assertEqual(self.peft.PeftModel.from_pretrained.call_args.kwargs["device_map"], options["device_map"])
        self.assertIs(options["quantization_config"], self.transformers.BitsAndBytesConfig.return_value)

    def test_quantized_cpu_fails_before_loading_weights(self):
        with self.assertRaisesRegex(ModelLoadError, "require CUDA"):
            load_model(Settings(loading="8bit"))
        self.transformers.AutoModelForCausalLM.from_pretrained.assert_not_called()
        self.bitsandbytes.assert_not_called()
