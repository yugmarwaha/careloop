"""Collect provider-reported usage within one evaluation, without storing prompts."""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from pydantic import BaseModel


class Usage(BaseModel):
    responses: int = 0
    missing_usage: int = 0
    input_tokens: int = 0
    cached_tokens: int = 0
    output_tokens: int = 0
    embedding_tokens: int = 0


_active: ContextVar[Usage | None] = ContextVar("model_usage", default=None)


@contextmanager
def measure_usage() -> Iterator[Usage]:
    usage = Usage()
    token = _active.set(usage)
    try:
        yield usage
    finally:
        _active.reset(token)


def record_usage(response: object, *, embedding: bool = False) -> None:
    totals = _active.get()
    if totals is None:
        return
    totals.responses += 1
    usage = getattr(response, "usage", None)
    if usage is None:
        totals.missing_usage += 1
    elif embedding:
        totals.embedding_tokens += usage.prompt_tokens
    else:
        totals.input_tokens += usage.input_tokens
        totals.output_tokens += usage.output_tokens
        details = getattr(usage, "input_tokens_details", None)
        totals.cached_tokens += getattr(details, "cached_tokens", 0) or 0
