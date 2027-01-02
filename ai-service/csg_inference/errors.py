from time import monotonic
from threading import Event


class ServiceError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code


def check_deadline(deadline: float, cancelled: Event) -> float:
    remaining = deadline - monotonic()
    if cancelled.is_set() or remaining <= 0:
        raise ServiceError(504, "generation_timeout", "The planning request exceeded its deadline.")
    return remaining
