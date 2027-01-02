import json

BASE_MODEL = "ricemonster/Text-to-CadQuery-Qwen2.5-1.5B"
BASE_REVISION = "c681b5856f8356146c1481881925017884e2d530"
MAX_TRAINING_TOKENS = 1024
MAX_GENERATION_TOKENS = 512
EOS_TOKEN_ID = 151645
PAD_TOKEN_ID = 151643

PROTOCOL = (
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
PROMPT_TEMPLATE = "### Instruction:\n{protocol}\nScene: {compact_scene_json}\nRequest: {instruction}\n\n### Response:\n"


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def make_prompt(instruction, scene):
    return PROMPT_TEMPLATE.format(
        protocol=PROTOCOL, compact_scene_json=compact_json(scene), instruction=instruction.strip()
    )
