"""Records Gemini's real answer for each synthetic document, for tests to replay.

Run it from `backend/` after `gcloud auth application-default login`:

    GOOGLE_CLOUD_PROJECT=qna-ymarwaha .venv/bin/python -m tests.model_responses.record

`--only documents/SYN-00001/lab_report.pdf,...` records just those. Each document is
read by `reading.read_document` itself, in a throwaway SQLite database, so Gemini
gets exactly the task, schema and attachment the worker sends, and nothing here copies
them. `RecordingBackend` keeps the raw text Gemini returned. A document whose reading
fails, after the model client's retries or because the answer did not validate, gets
no recording: it is printed, the run goes on, and the exit status is 1. Rerun those
with `--only`, and commit only a full set (`test_model_responses.py` checks).

Whoever changes `reading.PROMPT_VERSION` re-records every document in the same merge
request.
"""

import argparse
import json
import os
import secrets
import sys
import time
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from datetime import date

from pydantic import BaseModel
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.database import Base
from app.model_client import Attachment, Backend, ModelClient, ModelError, VertexBackend
from app.reading import PROMPT_VERSION, DocumentUnreadable, read_document
from app.tables import Document, Patient
from app.uploads import detect_type
from app.users import Role, User

from . import DATA, Recording, documents, file_sha256, save

PROJECT = "qna-ymarwaha"  # the team's project, docs/deployment.md
# Run from backend/ after `gcloud auth application-default login`.
COMMAND = f"GOOGLE_CLOUD_PROJECT={PROJECT} .venv/bin/python -m tests.model_responses.record"


class RecordingBackend:
    """Passes each call to `backend` and keeps the raw text of its last answer."""

    def __init__(self, backend: Backend):
        self._backend = backend
        self.text: str | None = None

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str:
        self.text = self._backend(prompt, schema, files)
        return self.text


def memory_engine() -> Engine:
    """An empty SQLite database in memory with every table `read_document` writes."""
    engine = create_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine)
    return engine


@contextmanager
def _documents_as_uploads() -> Iterator[None]:
    """`read_document` opens a document inside `UPLOAD_DIR`, so point that at `data/`
    while recording, and put back what was there."""
    before = os.environ.get("UPLOAD_DIR")
    os.environ["UPLOAD_DIR"] = str(DATA)
    get_settings.cache_clear()
    try:
        yield
    finally:
        if before is None:
            os.environ.pop("UPLOAD_DIR")
        else:
            os.environ["UPLOAD_DIR"] = before
        get_settings.cache_clear()


def read_synthetic(session: Session, path: str, client: ModelClient) -> Document:
    """Reads the document at `path` (as in `data/labels.json`) with `read_document`, as
    an upload of it would be: its type from its content, its type and date left unknown,
    under a new patient. Adds rows and never commits, as `read_document` does. Tests use
    it to replay a recording through the same steps that recorded it."""
    mime_type = detect_type((DATA / path).read_bytes())
    if mime_type is None:
        raise ValueError(f"{path} is not a PDF, PNG or JPG.")
    patient = Patient(mrn=f"REC-{secrets.token_hex(4)}", full_name="Recording Patient")
    nurse = User(email=f"{patient.mrn.lower()}@clinic.example", full_name="Recorder",
                 role=Role.nurse, password_hash="unused")
    session.add_all([patient, nurse])
    session.flush()
    document = Document(patient_id=patient.id, filename=os.path.basename(path),
                        mime_type=mime_type, storage_path=path, uploaded_by=nurse.id)
    session.add(document)
    session.flush()
    with _documents_as_uploads():
        read_document(session, document, client)
    return document


def record(
    engine: Engine,
    path: str,
    backend: Backend,
    sleep: Callable[[float], None] = time.sleep,
) -> Recording:
    """Reads the document at `path` with `backend` and returns Gemini's answer. Raises
    `ModelError` or `DocumentUnreadable` if the reading fails. Nothing it adds to
    `engine` outlives the call."""
    recorder = RecordingBackend(backend)
    with Session(engine) as session:
        read_synthetic(session, path, ModelClient(recorder, sleep=sleep))
        session.rollback()
    assert recorder.text is not None  # read_document succeeded, so Gemini answered
    return Recording(document=path, document_sha256=file_sha256(path),
                     model=get_settings().model_name,
                     prompt_version=PROMPT_VERSION, recorded_on=date.today().isoformat(),
                     answer=json.loads(recorder.text))


def _vertex() -> VertexBackend:
    settings = get_settings()
    if not settings.google_cloud_project:
        raise SystemExit("Set GOOGLE_CLOUD_PROJECT to the project that pays for Vertex AI.")
    return VertexBackend.from_settings(settings)


def main(argv: Sequence[str] | None = None, backend: Backend | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--only", help="comma-separated paths from data/labels.json")
    args = parser.parse_args(argv)

    paths = documents()
    if args.only:
        wanted = [p.strip() for p in args.only.split(",") if p.strip()]
        unknown = [p for p in wanted if p not in paths]
        if unknown:
            print(f"Not in data/labels.json: {', '.join(unknown)}", file=sys.stderr)
            return 2
        paths = wanted

    os.environ.setdefault("DATABASE_URL", "sqlite://")  # Settings need one; never used
    get_settings.cache_clear()
    backend = backend or _vertex()
    engine = memory_engine()
    failed = []
    for path in paths:
        try:
            recorded = record(engine, path, backend)
        except (ModelError, DocumentUnreadable) as error:
            print(f"FAILED   {path}: {error}")
            failed.append(path)
            continue
        file = save(recorded)
        print(f"recorded {path}: {len(recorded.answer.get('facts', []))} facts -> {file.name}")

    if failed:
        print(f"\n{len(failed)} of {len(paths)} failed and have no new recording. "
              f"Do not commit a partial set; rerun them:\n"
              f"  {COMMAND} --only {','.join(failed)}")
        return 1
    print(f"\nRecorded {len(paths)} documents.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
