"""The one way CareLoop calls the language model.

Every caller (the API, and later the RQ worker) uses `get_model_client().generate(...)`.
The interface contract:

- `generate(task, schema, files, untrusted=...)` returns an instance of `schema`, a
  Pydantic model, validated from the model's JSON. The model is told the schema, so it
  answers in that shape.
- `task` is the instruction, written in code. Text from documents or users never goes
  in it: it goes in `untrusted`, a label-to-text mapping. Every call is sent through
  `validation.build_prompt`, which marks the files and that text as data, never
  instructions.
- Every failure raises `ModelError` (or `ModelUnavailableError` once retries run out).
  Nothing else escapes, so a model outage never crashes the caller (requirements.md,
  T4). The message is technical; the worker shows the user plain words instead.
- `embed(texts, purpose=...)` returns one vector of `EMBEDDING_DIMENSIONS` numbers per
  text, in order, for retrieval: `"document"` for stored chunks, `"query"` for a
  search. Each vector is checked (its length, finite numbers, not all zeros) before it
  is returned. Embedding sends no prompt, so nothing in the text can instruct the
  model; the vectors are still model output and are checked like any other.
- `wrapped(wrap)` is a new client whose backend is `wrap(backend)`, with the same
  embedder, retries and checks, for a caller that scripts or records one task's
  calls (the evaluation does both).
- Temporary failures (timeouts, rate limits, server errors) are retried up to three
  times with a short backoff, for both calls. Anything else fails at once: retrying a
  bad request or a wrong-shaped answer only wastes time.

This module hides the provider: the SDK, credentials, model names, timeout, and how
errors are classified. `MODEL_PROVIDER` picks the backend: `openai` for the OpenAI
API, `mock` for a fake that needs no credentials (unit tests and CI).
"""

import base64
import math
import re
import time
import zlib
from collections import deque
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache, partial
from typing import TYPE_CHECKING, Any, Literal, Protocol, cast

from pydantic import BaseModel, ValidationError

from app.config import Settings, get_settings
from app.model_usage import record_usage
from app.validation import build_prompt

if TYPE_CHECKING:
    import openai

TIMEOUT_SECONDS = 60
MAX_RETRIES = 3
BACKOFF_SECONDS = 1.0  # Doubles after each retry: 1 s, 2 s, 4 s.

# The length of every embedding. The `document_chunks.embedding` column is declared
# with it, so changing it needs a migration and a re-reading of every document.
EMBEDDING_DIMENSIONS = 768

# What a text is embedded for. Retrieval models embed a passage and a question about
# it differently, so stored chunks and search queries must say which they are.
EmbeddingPurpose = Literal["document", "query"]


class ModelError(Exception):
    """The model call failed. `str(error)` is the technical reason, for logs; it can
    hold HTTP codes. The worker turns the error type into plain words for the user."""


class TransientModelError(ModelError):
    """A failure that may pass if retried: a timeout, a rate limit or a server error.

    Backends raise it; `ModelClient` retries it. If retries run out, callers see a
    `ModelUnavailableError`.
    """


class ModelUnavailableError(ModelError):
    """Every retry failed: the model did not answer. Retrying later may work."""


@dataclass(frozen=True)
class Attachment:
    """A file sent with the prompt, such as an uploaded PDF. The model reads it directly."""

    data: bytes
    mime_type: str = "application/pdf"


class Backend(Protocol):
    """Turns a prompt into the model's raw JSON text.

    It raises `TransientModelError` for failures worth retrying and `ModelError` for
    the rest. Retries and validation live in `ModelClient`, so every backend gets them.
    """

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str: ...


class Embedder(Protocol):
    """Turns one text into its raw vector, raising like a `Backend` does. Retries and
    the checks on the vector live in `ModelClient.embed`."""

    def __call__(self, text: str, purpose: EmbeddingPurpose) -> list[float]: ...


class ModelClient:
    def __init__(
        self,
        backend: Backend,
        sleep: Callable[[float], None] = time.sleep,
        embedder: Embedder | None = None,
    ):
        self._backend = backend
        self._sleep = sleep  # Injected so tests can retry without waiting.
        # Without one, the offline fake: tests that read documents need no setup.
        # `get_model_client` passes OpenAI's for MODEL_PROVIDER=openai.
        self._embedder: Embedder = embedder or HashEmbedder()

    def generate[T: BaseModel](
        self,
        task: str,
        schema: type[T],
        files: Sequence[Attachment] = (),
        untrusted: Mapping[str, str] | None = None,
    ) -> T:
        prompt = build_prompt(task, untrusted)
        text = self._with_retries(lambda: self._backend(prompt, schema, files))
        try:
            return schema.model_validate_json(text)
        except ValidationError as error:
            # Not retried: the schema already constrains the model, so a wrong shape is
            # rare and a second try is unlikely to fix it.
            raise ModelError(
                f"The model's answer did not match the expected format "
                f"({error.error_count()} problem(s))."
            ) from error

    def embed(
        self, texts: Sequence[str], purpose: EmbeddingPurpose = "document"
    ) -> list[list[float]]:
        """One checked vector per text, in order, one request per text, so a retry
        repeats only the text that failed (decision sbhargava24/009)."""
        vectors = []
        for text in texts:
            vector = self._with_retries(partial(self._embedder, text, purpose))
            _check_vector(vector)
            vectors.append(vector)
        return vectors

    def wrapped(self, wrap: Callable[[Backend], Backend]) -> "ModelClient":
        """A new client whose backend is `wrap(this client's backend)`, with the same
        embedder, retries and checks. This client is left as it was. The evaluation
        uses it to give one case a scripted answer or to record the prompts it sends,
        while embedding still goes to the real model."""
        return ModelClient(wrap(self._backend), sleep=self._sleep, embedder=self._embedder)

    def _with_retries[R](self, call: Callable[[], R]) -> R:
        delay = BACKOFF_SECONDS
        for retry in range(MAX_RETRIES + 1):
            try:
                return call()
            except TransientModelError as error:
                if retry == MAX_RETRIES:
                    raise ModelUnavailableError(
                        f"The model is unavailable after {MAX_RETRIES} retries: {error}"
                    ) from error
                self._sleep(delay)
                delay *= 2
        raise AssertionError("unreachable")


def _check_vector(vector: Sequence[float]) -> None:
    """Raises `ModelError` for a vector the `document_chunks` column cannot hold or a
    cosine search cannot compare: the wrong length, a value that is not a finite number,
    or all zeros, which has no direction."""
    if len(vector) != EMBEDDING_DIMENSIONS:
        raise ModelError(
            f"The embedding has {len(vector)} numbers, not {EMBEDDING_DIMENSIONS} numbers."
        )
    if not all(math.isfinite(x) for x in vector):
        raise ModelError("The embedding holds a value that is not a finite number.")
    if not any(vector):
        raise ModelError("The embedding is all zeros.")


class FakeBackend:
    """Returns scripted answers in order, with no network and no credentials.

    Each answer is JSON text, or an exception to raise (to test failures). Once the
    script runs out, it answers `{}`, which validates for schemas whose fields all have
    defaults, such as an extraction whose fact lists default to empty. That keeps
    `MODEL_PROVIDER=mock` usable for running the app without an API key.
    """

    def __init__(self, answers: Iterable[str | Exception] = ()):
        self._answers = deque(answers)
        self.calls: list[str] = []  # The prompts received, for tests to inspect.

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str:
        self.calls.append(prompt)
        if not self._answers:
            return "{}"
        answer = self._answers.popleft()
        if isinstance(answer, Exception):
            raise answer
        return answer


class HashEmbedder:
    """An offline embedder for tests and MODEL_PROVIDER=mock: each word (letters and
    digits, any case) adds to one of the `EMBEDDING_DIMENSIONS` positions picked by its
    CRC-32, and the vector is scaled to length 1. Texts that share words point the same
    way, so a search in the mock app still finds the chunk with the words searched for.
    It knows no synonyms, and `purpose` changes nothing."""

    def __call__(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        vector = [0.0] * EMBEDDING_DIMENSIONS
        for word in re.findall(r"[a-z0-9]+", text.lower()):
            vector[zlib.crc32(word.encode()) % EMBEDDING_DIMENSIONS] += 1.0
        if not any(vector):
            vector[0] = 1.0  # A text with no words still needs a direction.
        length = math.sqrt(sum(x * x for x in vector))
        return [x / length for x in vector]


# HTTP statuses worth retrying: request timeout, rate limit, and server errors.
_RETRYABLE_STATUSES = {408, 429, 500, 502, 503, 504}


@contextmanager
def _sorted_sdk_errors(service: str) -> Iterator[None]:
    """Turns the SDK's errors into `TransientModelError` (worth a retry) or
    `ModelError`. `service` names the model in the reason, such as "The model"."""
    import openai

    try:
        yield
    except openai.APIStatusError as error:
        reason = f"{service} returned HTTP {error.status_code}: {error.message}"
        if error.status_code in _RETRYABLE_STATUSES:
            raise TransientModelError(reason) from error
        if error.status_code == 401:
            reason = "OpenAI refused OPENAI_API_KEY (HTTP 401). Check the key in .env."
        raise ModelError(reason) from error
    except openai.APIConnectionError as error:  # includes APITimeoutError
        raise TransientModelError(
            f"{service} did not answer in time or the connection failed ({type(error).__name__})."
        ) from error


def _strict_schema(schema: type[BaseModel]) -> dict[str, Any]:
    """The JSON schema of `schema` in the form OpenAI's strict Structured Outputs
    accept: every property required, no extra properties, and no `default` keys.

    A field with a default is optional to Pydantic but required here, so the model
    always answers every field; validation then reads it as usual. The conversion is
    the SDK's own (`to_strict_json_schema`, a private module, so requirements.txt pins
    the SDK's major version); this function only drops the defaults it leaves in."""
    from openai.lib._pydantic import to_strict_json_schema

    def without_defaults(node: Any) -> Any:
        if isinstance(node, dict):
            return {k: without_defaults(v) for k, v in node.items() if k != "default"}
        if isinstance(node, list):
            return [without_defaults(v) for v in node]
        return node

    return cast(dict[str, Any], without_defaults(to_strict_json_schema(schema)))


def _file_part(file: Attachment) -> dict[str, str]:
    """One attachment as a Responses API input part: a PDF as a file, a PNG or JPG
    as an image, both inline as base64 data URLs so nothing is uploaded first."""
    url = f"data:{file.mime_type};base64,{base64.b64encode(file.data).decode()}"
    if file.mime_type == "application/pdf":
        return {"type": "input_file", "filename": "document.pdf", "file_data": url}
    return {"type": "input_image", "image_url": url}


class OpenAIBackend:
    """Generation and embeddings on the OpenAI API, through the official SDK.

    Generation uses the Responses API with a strict JSON schema (`_strict_schema`), so
    the answer is JSON in the schema's shape; `ModelClient` still validates it. The
    SDK's own retries are off: `ModelClient` retries, the same way for every backend.

    The key is `OPENAI_API_KEY`, read from the environment (`.env` locally, the
    server's `.env` in production), never from a committed file. The SDK client is
    built on the first call, so importing this module needs no key.
    """

    def __init__(self, api_key: str, model: str, embedding_model: str):
        self._api_key = api_key
        self._model = model
        self._embedding_model = embedding_model
        self._client: openai.OpenAI | None = None

    @classmethod
    def from_settings(cls, settings: Settings) -> "OpenAIBackend":
        """The backend the environment describes. The one place settings become an
        `OpenAIBackend`, shared by `get_model_client` and the response recorder."""
        if not settings.openai_api_key:
            raise ModelError("OPENAI_API_KEY must be set when MODEL_PROVIDER=openai.")
        return cls(
            api_key=settings.openai_api_key.get_secret_value(),
            model=settings.model_name,
            embedding_model=settings.embedding_model,
        )

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str:
        content = [*(_file_part(f) for f in files), {"type": "input_text", "text": prompt}]
        with _sorted_sdk_errors("The model"):
            response = self._sdk_client().responses.create(
                model=self._model,
                input=cast(Any, [{"role": "user", "content": content}]),
                text={"format": {
                    "type": "json_schema",
                    "name": schema.__name__,
                    "schema": _strict_schema(schema),
                    "strict": True,
                }},
            )

        record_usage(response)
        if response.status == "incomplete":
            details = response.incomplete_details
            why = details.reason if details else "unknown reason"
            raise ModelError(f"The model's answer was cut off ({why}).")
        for item in response.output:
            for part in getattr(item, "content", None) or []:
                if getattr(part, "type", None) == "refusal":
                    raise ModelError(f"The model refused to answer: {part.refusal}")
        if not response.output_text:
            raise ModelError("The model returned an empty answer.")
        return response.output_text

    def embed(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        """The `Embedder` for OpenAI: one text per request, cut to
        `EMBEDDING_DIMENSIONS` numbers by the model itself. OpenAI's embedding models
        embed a passage and a question the same way, so `purpose` changes nothing."""
        with _sorted_sdk_errors("The embedding model"):
            response = self._sdk_client().embeddings.create(
                model=self._embedding_model, input=text, dimensions=EMBEDDING_DIMENSIONS
            )

        record_usage(response, embedding=True)
        if len(response.data) != 1 or not response.data[0].embedding:
            raise ModelError("The embedding model returned no vector.")
        return list(response.data[0].embedding)

    def _sdk_client(self) -> "openai.OpenAI":
        if self._client is None:
            import openai

            self._client = openai.OpenAI(
                api_key=self._api_key, timeout=TIMEOUT_SECONDS, max_retries=0
            )
        return self._client


@lru_cache
def get_model_client() -> ModelClient:
    """The shared client, chosen by `MODEL_PROVIDER`. Tests call `cache_clear()`."""
    settings = get_settings()
    if settings.model_provider == "mock":
        return ModelClient(FakeBackend(), embedder=HashEmbedder())
    backend = OpenAIBackend.from_settings(settings)
    return ModelClient(backend, embedder=backend.embed)
