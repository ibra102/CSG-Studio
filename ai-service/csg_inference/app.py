import asyncio
import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from threading import Event
from time import monotonic

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator

from .config import Settings
from .errors import ServiceError, check_deadline
from .model import Generator, ModelLoadError, load_model
from .protocol import make_prompt
from .validation import PlanValidator, parse_plan

logger = logging.getLogger(__name__)
MAX_PROMPT_BYTES = 128 * 1024


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    instruction: str = Field(min_length=1, max_length=16_384)
    scene: dict[str, JsonValue]

    @field_validator("instruction")
    @classmethod
    def nonblank_instruction(cls, value):
        if not value.strip():
            raise ValueError("Expected a nonblank instruction.")
        return value

    @field_validator("scene")
    @classmethod
    def scene_shape(cls, scene):
        if set(scene) != {"objects", "selection", "replay"} or any(
            not isinstance(value, list) for value in scene.values()
        ):
            raise ValueError("Expected an AIScene with objects, selection and replay arrays.")
        object_ids = set()
        for item in scene["objects"]:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not item["id"].strip():
                raise ValueError("Expected each scene object to have a nonblank ID.")
            if item["id"] in object_ids:
                raise ValueError("Scene object IDs must be unique.")
            object_ids.add(item["id"])
        if any(not isinstance(item, str) or item not in object_ids for item in scene["selection"]):
            raise ValueError("Scene selection must reference existing object IDs.")
        if any(not isinstance(item, dict) for item in scene["replay"]):
            raise ValueError("Scene replay must contain CAD command objects.")
        return scene


class Runtime:
    def __init__(self, settings: Settings, loader: Callable[[Settings], Generator]):
        self.settings = settings
        self.loader = loader
        self.validator = PlanValidator(settings)
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="csg-inference")
        self.model: Generator | None = None
        self.state = "loading"
        self.readiness_error = "model_loading"
        self.active: asyncio.Future | None = None
        self.cancelled: Event | None = None

    def initialize(self) -> Generator:
        self.validator.validate(
            {"status": "clarify", "question": "Which dimensions?"},
            {"objects": []}, monotonic() + self.settings.validator_timeout_seconds, Event(),
        )
        return self.loader(self.settings)

    async def load(self):
        try:
            self.model = await asyncio.get_running_loop().run_in_executor(self.pool, self.initialize)
        except ServiceError as exc:
            self.state = "failed"
            self.readiness_error = "validator_unavailable"
            logger.error("%s Check CSG_AI_NODE and the repository layout.", exc)
        except ModelLoadError as exc:
            self.state = "failed"
            self.readiness_error = "model_load_failed"
            logger.error("%s", exc)
        except Exception:
            self.state = "failed"
            self.readiness_error = "model_load_failed"
            logger.exception("Model loading failed.")
        else:
            self.state = "ready"
            logger.info("Inference model and TypeScript validator are ready.")

    def generate_plan(self, model: Generator, prompt: str, scene: dict, deadline: float, cancelled: Event):
        generated = model.generate(prompt, deadline, cancelled)
        check_deadline(deadline, cancelled)
        plan = parse_plan(generated)
        self.validator.validate(plan, scene, deadline, cancelled)
        return plan

    async def plan(self, payload: PlanRequest):
        model = self.model
        if model is None:
            raise ServiceError(503, self.readiness_error, "The inference service is not ready.")
        if self.active is not None and not self.active.done():
            raise ServiceError(503, "model_busy", "The model is processing another request.")
        try:
            prompt = make_prompt(payload.instruction, payload.scene)
            if len(prompt.encode("utf-8")) > MAX_PROMPT_BYTES:
                raise ServiceError(422, "prompt_too_long", "The scene and instruction exceed the prompt size limit.")
        except (ValueError, RecursionError) as exc:
            raise ServiceError(422, "invalid_request", "The scene and instruction must be valid Unicode JSON.") from exc

        cancelled = self.cancelled = Event()
        deadline = monotonic() + self.settings.timeout_seconds
        active = self.active = asyncio.get_running_loop().run_in_executor(
            self.pool, self.generate_plan, model, prompt, payload.scene, deadline, cancelled,
        )
        # Consume errors from jobs whose HTTP client has already timed out.
        active.add_done_callback(lambda completed: completed.exception() if not completed.cancelled() else None)
        try:
            return await asyncio.wait_for(asyncio.shield(active), timeout=check_deadline(deadline, cancelled))
        except TimeoutError as exc:
            cancelled.set()
            raise ServiceError(504, "generation_timeout", "The planning request exceeded its deadline.") from exc
        except asyncio.CancelledError:
            cancelled.set()
            raise
        except ServiceError:
            raise
        except Exception as exc:
            logger.error("Model generation failed (%s).", type(exc).__name__)
            raise ServiceError(503, "generation_failed", "Model generation failed.") from exc


def create_app(settings: Settings | None = None, loader: Callable[[Settings], Generator] = load_model) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        runtime = Runtime(settings if settings is not None else Settings.from_env(), loader)
        app.state.runtime = runtime
        startup = asyncio.create_task(runtime.load())
        try:
            yield
        finally:
            if runtime.cancelled is not None:
                runtime.cancelled.set()
            startup.cancel()
            await asyncio.gather(startup, return_exceptions=True)
            await asyncio.to_thread(runtime.pool.shutdown, cancel_futures=True)

    app = FastAPI(title="CSG Studio AI Inference", version="1.0.0", lifespan=lifespan)

    @app.exception_handler(ServiceError)
    async def service_error(_request, exc: ServiceError):
        return JSONResponse(status_code=exc.status, content={"error": {"code": exc.code, "message": str(exc)}})

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request, _exc):
        return await service_error(
            _request, ServiceError(422, "invalid_request", "Expected an instruction and a valid AIScene."),
        )

    @app.get("/health/live")
    async def live():
        return {"status": "alive"}

    @app.get("/health/ready")
    async def ready():
        runtime = app.state.runtime
        if runtime.state != "ready":
            return JSONResponse(status_code=503, content={"status": runtime.state, "code": runtime.readiness_error})
        return {"status": "ready"}

    @app.post(
        "/v1/plan",
        responses={code: {"model": ErrorResponse} for code in (422, 502, 503, 504)},
    )
    async def plan(payload: PlanRequest) -> dict:
        return await app.state.runtime.plan(payload)

    return app


app = create_app()
