from app.reading import PROMPT_VERSION
from tests import model_responses
from tests.model_responses import (
    documents,
    file_sha256,
    recording,
    recording_path,
)
from tests.model_responses.record import COMMAND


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
