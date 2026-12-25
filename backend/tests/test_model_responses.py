import hashlib
import json
import os
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.facts import FactStatus
from app.model_client import FakeBackend, ModelClient, ModelError, TransientModelError
from app.reading import PROMPT_VERSION, SCAN_TASK, TASK
from app.tables import FactRow
from tests import model_responses
from tests.model_responses import (
    DATA,
    Recording,
    documents,
    file_sha256,
    labelled,
    perfect,
    recorded,
    recording,
    recording_path,
    save,
)
from tests.model_responses.record import (
    COMMAND,
    main,
    memory_engine,
    read_synthetic,
    record,
)

PDF = "documents/SYN-00001/lab_report.pdf"
SCAN = "documents/SYN-00001/prescription.png"


@pytest.fixture
def recordings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Recordings go to a temporary folder, never over the committed ones."""
    monkeypatch.setattr(model_responses, "RECORDINGS", tmp_path)
    return tmp_path


class Seen:
    """A fake model that answers in order and keeps what each call sent."""

    def __init__(self, *answers: str | Exception) -> None:
        self.calls: list[tuple[str, Any, list[Any]]] = []
        self._fake = FakeBackend(answers)

    def __call__(self, prompt: str, schema: Any, files: Any) -> str:
        self.calls.append((prompt, schema, list(files)))
        return self._fake(prompt, schema, files)


# --- recording one document ---------------------------------------------------------


def test_a_pdf_is_recorded_through_read_document() -> None:
    model = Seen(perfect(PDF))

    result = record(memory_engine(), PDF, model)

    assert result.answer == json.loads(perfect(PDF))
    assert (result.document, result.prompt_version) == (PDF, PROMPT_VERSION)
    assert result.document_sha256 == hashlib.sha256((DATA / PDF).read_bytes()).hexdigest()
    [(prompt, _, files)] = model.calls
    assert prompt.startswith(TASK)
    assert files[0].mime_type == "application/pdf"


def test_a_scan_is_known_by_its_content_and_gets_the_scan_task() -> None:
    model = Seen(perfect(SCAN))

    record(memory_engine(), SCAN, model)

    [(prompt, _, files)] = model.calls
    assert prompt.startswith(SCAN_TASK)
    assert files[0].mime_type == "image/png"


def test_the_raw_text_kept_is_the_answer_that_passed_after_a_retry() -> None:
    model = Seen(TransientModelError("503"), perfect(PDF))

    result = record(memory_engine(), PDF, model, sleep=lambda _: None)

    assert len(model.calls) == 2
    assert result.answer == json.loads(perfect(PDF))


def test_an_answer_that_does_not_validate_is_not_recorded() -> None:
    with pytest.raises(ModelError):
        record(memory_engine(), PDF, Seen('{"facts": [{"kind": "spell"}]}'))


def test_recording_leaves_nothing_behind(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", "somewhere-else")
    engine = memory_engine()

    record(engine, PDF, Seen(perfect(PDF)))
    record(engine, PDF, Seen(perfect(PDF)))  # the same patient again: nothing was kept

    assert os.environ["UPLOAD_DIR"] == "somewhere-else"


# --- the files ----------------------------------------------------------------------


def test_a_saved_recording_replays_as_the_same_answer(recordings: Path) -> None:
    saved = Recording(document=PDF, document_sha256="ab", model="m", prompt_version="v", recorded_on="2026-11-29",
                      answer={"facts": [], "document_type": "lab_report"})

    file = save(saved)

    assert file == recordings / "SYN-00001" / "lab_report.pdf.json"
    assert recording(PDF) == saved
    assert json.loads(recorded(PDF)) == saved.answer


def test_a_missing_recording_is_named(recordings: Path) -> None:
    with pytest.raises(FileNotFoundError, match="lab_report.pdf has no recording"):
        recording(PDF)


# --- the command --------------------------------------------------------------------


def test_a_failed_document_gets_no_recording_and_the_run_goes_on(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    model = Seen(ModelError("The model returned HTTP 400"), perfect(PDF))

    status = main(["--only", f"{SCAN},{PDF}"], backend=model)

    out = capsys.readouterr().out
    assert status == 1
    assert not recording_path(SCAN).exists()
    assert recording(PDF).answer == json.loads(perfect(PDF))
    assert f"FAILED   {SCAN}: The model returned HTTP 400" in out
    assert f"--only {SCAN}\n" in out
    assert "Do not commit a partial set" in out


def test_a_full_success_exits_zero(recordings: Path) -> None:
    assert main(["--only", PDF], backend=Seen(perfect(PDF))) == 0


def test_an_unknown_document_stops_before_any_call(
    recordings: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    model = Seen()

    assert main(["--only", "documents/SYN-09999/x.pdf"], backend=model) == 2
    assert model.calls == []
    assert "Not in data/labels.json: documents/SYN-09999/x.pdf" in capsys.readouterr().err


# --- the committed recordings -------------------------------------------------------


def test_every_labelled_document_has_one_recording_and_nothing_else_does() -> None:
    committed = {f for f in model_responses.RECORDINGS.rglob("*.json")}
    expected = {recording_path(p) for p in documents()}

    assert committed - expected == set(), "recordings for documents not in data/labels.json"
    assert expected - committed == set(), (
        f"documents with no recording; never commit a partial set. From backend/: {COMMAND}")


def test_every_recording_answers_the_current_prompt() -> None:
    old = {path: recording(path).prompt_version for path in documents()
           if recording(path).prompt_version != PROMPT_VERSION}

    assert old == {}, (
        f"These answered an older prompt than reading.PROMPT_VERSION, {PROMPT_VERSION}. "
        f"Re-record every document in this merge request, from backend/: {COMMAND}")
    assert all(recording(path).document == path for path in documents())


def test_every_recording_read_its_document_as_it_is_now() -> None:
    changed = [path for path in documents()
               if recording(path).document_sha256 != file_sha256(path)]

    assert changed == [], (
        "These files in data/ have changed since they were recorded. Re-record them in "
        f"this merge request, from backend/: {COMMAND} --only {','.join(changed)}")


@pytest.mark.parametrize("path", documents())
def test_each_recording_reads_into_checked_unapproved_facts(db: Session, path: str) -> None:
    answer = recording(path).answer

    document = read_synthetic(db, path, ModelClient(FakeBackend([recorded(path)])))

    rows = db.scalars(select(FactRow).where(FactRow.document_id == document.id)).all()
    assert len(rows) == len(answer["facts"]) == len(labelled(path)["facts"])
    assert {r.status for r in rows} <= {FactStatus.pending, FactStatus.unverified}
    assert all(r.problems for r in rows if r.status is FactStatus.unverified)
