"""The one way CareLoop calls Gemini.

Every caller (the API, and later the RQ worker) uses `get_model_client().generate(...)`.
The interface contract:

- `generate(task, schema, files, untrusted=...)` returns an instance of `schema`, a
  Pydantic model, validated from the model's JSON. Gemini is told the schema, so it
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
errors are classified. `MODEL_PROVIDER` picks the backend: `vertex` for Gemini on
Vertex AI, `mock` for a fake that needs no credentials (unit tests and CI).
"""

import math
import re
import time
import zlib
from collections import deque
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache, partial
from types import ModuleType
from typing import TYPE_CHECKING, Literal, Protocol

import httpx
from pydantic import BaseModel, ValidationError

from app.config import Settings, get_settings
from app.validation import build_prompt

if TYPE_CHECKING:
    from google import genai

httpx2: ModuleType | None
try:  # The SDK uses httpx2, a fork of httpx, when it is installed.
    import httpx2
except ImportError:  # pragma: no cover
    httpx2 = None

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
    """A file sent with the prompt, such as an uploaded PDF. Gemini reads it directly."""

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
        # `get_model_client` passes Vertex's for MODEL_PROVIDER=vertex.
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
            # Not retried: the schema already constrains Gemini, so a wrong shape is
            # rare and a second try is unlikely to fix it.
            raise ModelError(
                f"The model's answer did not match the expected format "
                f"({error.error_count()} problem(s))."
            ) from error

    def embed(
        self, texts: Sequence[str], purpose: EmbeddingPurpose = "document"
    ) -> list[list[float]]:
        """One checked vector per text, in order, one request per text: Vertex's docs
        give `gemini-embedding-001` one text per request (decision sbhargava24/009)."""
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
    `MODEL_PROVIDER=mock` usable for running the app without Google Cloud.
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


# Network failures that may pass on retry, from whichever httpx the SDK uses.
_TRANSPORT_ERRORS: tuple[type[Exception], ...] = (
    httpx.TransportError,
    TimeoutError,
    ConnectionError,
) + ((httpx2.TransportError,) if httpx2 else ())

# HTTP statuses worth retrying: request timeout, rate limit, and server errors.
_RETRYABLE_STATUSES = {408, 429, 500, 502, 503, 504}


# The Vertex task type for each purpose.
_TASK_TYPES: dict[EmbeddingPurpose, str] = {
    "document": "RETRIEVAL_DOCUMENT",
    "query": "RETRIEVAL_QUERY",
}


@contextmanager
def _sorted_sdk_errors(service: str) -> Iterator[None]:
    """Turns the SDK's errors into `TransientModelError` (worth a retry) or
    `ModelError`. `service` names the model in the reason, such as "Gemini"."""
    from google.auth.exceptions import DefaultCredentialsError
    from google.genai import errors

    try:
        yield
    except errors.APIError as error:
        reason = f"{service} returned HTTP {error.code}: {error.message}"
        if error.code in _RETRYABLE_STATUSES:
            raise TransientModelError(reason) from error
        raise ModelError(reason) from error
    except _TRANSPORT_ERRORS as error:
        raise TransientModelError(
            f"{service} did not answer in time or the connection failed ({type(error).__name__})."
        ) from error
    except DefaultCredentialsError as error:
        raise ModelError("The server has no Google Cloud credentials for Vertex AI.") from error


class VertexBackend:
    """Gemini and the embedding model on Vertex AI, through the Google Gen AI SDK.

    Each model is called at its own location: `location` for Gemini and
    `embedding_location` for the embedding model, because no one location serves both
    (decision sbhargava24/017). An SDK client is bound to one location, so there is one
    per location, built on its first call and reused.

    Credentials come from Application Default Credentials: the VM's attached service
    account in production, `gcloud auth application-default login` on a laptop. No key
    file is read. Building the SDK client on the first call turns a missing credential
    into a `ModelError` there instead of an import-time crash.
    """

    def __init__(
        self,
        project: str,
        location: str,
        model: str,
        embedding_model: str,
        embedding_location: str,
    ):
        self._project = project
        self._location = location
        self._model = model
        self._embedding_model = embedding_model
        self._embedding_location = embedding_location
        self._clients: dict[str, genai.Client] = {}

    @classmethod
    def from_settings(cls, settings: Settings) -> "VertexBackend":
        """The backend the environment describes. The one place settings become a
        `VertexBackend`, shared by `get_model_client` and the response recorder."""
        if not settings.google_cloud_project:
            raise ModelError("GOOGLE_CLOUD_PROJECT must be set when MODEL_PROVIDER=vertex.")
        return cls(
            project=settings.google_cloud_project,
            location=settings.google_cloud_location,
            model=settings.model_name,
            embedding_model=settings.embedding_model,
            embedding_location=settings.google_cloud_embedding_location,
        )

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str:
        from google.genai import types

        config = types.GenerateContentConfig(
            response_mime_type="application/json", response_schema=schema
        )
        contents = [
            *(types.Part.from_bytes(data=f.data, mime_type=f.mime_type) for f in files),
            prompt,
        ]
        with _sorted_sdk_errors("Gemini"):
            response = self._sdk_client(self._location).models.generate_content(
                model=self._model, contents=contents, config=config
            )

        if not response.text:
            # For example, the answer was blocked by a safety filter.
            raise ModelError("Gemini returned an empty answer.")
        return response.text

    def embed(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        """The `Embedder` for Vertex: one text per request, cut to
        `EMBEDDING_DIMENSIONS` numbers by the model itself."""
        from google.genai import types

        config = types.EmbedContentConfig(
            task_type=_TASK_TYPES[purpose], output_dimensionality=EMBEDDING_DIMENSIONS
        )
        with _sorted_sdk_errors("The embedding model"):
            response = self._sdk_client(self._embedding_location).models.embed_content(
                model=self._embedding_model, contents=text, config=config
            )

        embeddings = response.embeddings or []
        if len(embeddings) != 1 or not embeddings[0].values:
            raise ModelError("The embedding model returned no vector.")
        return list(embeddings[0].values)

    def _sdk_client(self, location: str) -> "genai.Client":
        if location not in self._clients:
            from google import genai
            from google.genai import types

            self._clients[location] = genai.Client(
                vertexai=True,
                project=self._project,
                location=location,
                http_options=types.HttpOptions(timeout=TIMEOUT_SECONDS * 1000),  # ms
            )
        return self._clients[location]


@lru_cache
def get_model_client() -> ModelClient:
    """The shared client, chosen by `MODEL_PROVIDER`. Tests call `cache_clear()`."""
    settings = get_settings()
    if settings.model_provider == "mock":
        return ModelClient(FakeBackend(), embedder=HashEmbedder())
    vertex = VertexBackend.from_settings(settings)
    return ModelClient(vertex, embedder=vertex.embed)
