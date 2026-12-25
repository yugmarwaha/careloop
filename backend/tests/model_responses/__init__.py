"""The model's answers for the synthetic documents in `data/`, for tests to hand to
`FakeBackend`.

The interface contract:

- `path` is a document's path as `data/labels.json` gives it, such as
  `documents/SYN-00001/discharge_summary.pdf`. `documents()` lists them all.
- `perfect(path, **extra)` is the JSON text a perfect model would answer for
  `reading.read_document`'s call: every hand-labelled fact, the document's type and
  date, and `extra` on top (such as `pages=` for a scan's transcription). Use it when a
  test needs a known, correct reading.
- `recorded(path)` is the JSON text the model really answered for that call, recorded from
  the document itself by `record.py`. It is what the model does, slips included, so a
  test meets a realistic answer. `recording(path)` is the whole `Recording`, with the
  model, the `reading.PROMPT_VERSION` it answered and the SHA-256 of the file it read
  (`file_sha256(path)`), so a test can tell when either has changed; `save` writes one.
- `labelled(path)` is the document's entry in `data/labels.json`, for a test that
  compares what was stored with what should have been.
- `contradictions(*pairs)` is the JSON text the model answers for the contradiction check
  (`app.contradictions`, rule C5): each pair is `(fact_id, other_fact_id, reason)`.
  `contradictions()` reports none, which is what a perfect model answers for every
  synthetic patient, since `data/labels.json` plants no C5.

This module is the only code that knows the recordings' file format.
"""

import hashlib
import json
from dataclasses import asdict, dataclass
from functools import cache
from pathlib import Path
from typing import Any

from app.config import REPO_ROOT
from app.facts import ExtractedFact

DATA = REPO_ROOT / "data"
LABELS_PATH = DATA / "labels.json"
CONFIDENCE = 0.9  # what a perfect answer claims; nothing scores or checks it
RECORDINGS = Path(__file__).parent / "recordings"


@cache
def _labels() -> dict[str, dict[str, Any]]:
    documents = json.loads(LABELS_PATH.read_text())["documents"]
    return {d["path"]: d for d in documents}


def documents() -> list[str]:
    """Every labelled document's path, in `data/labels.json` order."""
    return list(_labels())


def labelled(path: str) -> dict[str, Any]:
    try:
        return _labels()[path]
    except KeyError:
        raise KeyError(f"{path} is not a document in data/labels.json.") from None


def contradictions(*pairs: tuple[int, int, str]) -> str:
    return json.dumps({"contradictions": [
        {"fact_id": a, "other_fact_id": b, "reason": reason} for a, b, reason in pairs]})


def perfect(path: str, **extra: Any) -> str:
    document = labelled(path)
    # A label holds the model's fields plus our own `id`; keep only what the model answers.
    facts = [{**{k: v for k, v in f.items() if k in ExtractedFact.model_fields},
              "confidence": CONFIDENCE} for f in document["facts"]]
    return json.dumps({"document_type": document["doc_type"],
                       "document_date": document["document_date"],
                       "facts": facts, **extra})


@dataclass(frozen=True)
class Recording:
    document: str  # the path in data/labels.json
    document_sha256: str  # of the file the model read; stale once the document changes
    model: str  # MODEL_NAME when it was recorded
    prompt_version: str  # reading.PROMPT_VERSION it answered
    recorded_on: str  # ISO date
    # The model's JSON, parsed so a re-recording diffs line by line. Validation parses
    # the text anyway, so replaying `json.dumps(answer)` reads exactly the same.
    answer: dict[str, Any]

    def text(self) -> str:
        return json.dumps(self.answer)


def file_sha256(path: str) -> str:
    return hashlib.sha256((DATA / path).read_bytes()).hexdigest()


def recording_path(path: str) -> Path:
    """`documents/SYN-00001/lab_report.pdf` -> `recordings/SYN-00001/lab_report.pdf.json`."""
    return RECORDINGS / f"{Path(path).relative_to('documents')}.json"


def recording(path: str) -> Recording:
    file = recording_path(path)
    if not file.is_file():
        raise FileNotFoundError(f"{path} has no recording at {file}.")
    return Recording(**json.loads(file.read_text()))


def recorded(path: str) -> str:
    return recording(path).text()


def save(recorded: Recording) -> Path:
    file = recording_path(recorded.document)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(asdict(recorded), indent=2, ensure_ascii=False) + "\n")
    return file
