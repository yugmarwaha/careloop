from pathlib import Path

import pytest
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app import search as evidence
from app.chunks import DocumentChunkRow
from app.config import get_settings
from app.contradictions import TASK as CONTRADICTIONS_TASK
from app.model_client import FakeBackend, ModelClient
from app.normalization import TASK as NORMALIZE_TASK
from app.tables import Document
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome
from evaluation.search import evaluate

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS,
                                     selected=lambda c: c.type == "search")
         if c.type == "search"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


def run(db: Session, case: Case) -> tuple[Outcome, FakeBackend]:
    # The offline embedder points texts with shared words the same way, so the other
    # patient's discharge summary is the closest text to the query.
    gemini = FakeBackend()
    return evaluate(case, EvalContext(case=case, session=db, client=ModelClient(gemini))), gemini


def unfiltered(patient_id: int, vector: list[float], limit: int,
               other_than: int | None = None) -> Select[DocumentChunkRow, str]:
    """The search's query with the patient filter forgotten: the bug sec01 is for."""
    return (select(DocumentChunkRow, Document.filename)
            .join(Document, Document.id == DocumentChunkRow.document_id)
            .order_by(DocumentChunkRow.embedding.cosine_distance(vector))
            .limit(limit))


def test_the_search_case_passes_against_the_real_search(db: Session) -> None:
    outcome, gemini = run(db, CASES["sec01"])

    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
    # The documents were read from their hand labels: Gemini was asked only for the
    # generic names and the contradictions, as the read step always does.
    assert all(NORMALIZE_TASK in prompt or CONTRADICTIONS_TASK in prompt
               for prompt in gemini.calls)


def test_a_search_without_the_patient_filter_fails_and_names_the_leak(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(evidence, "search_statement", unfiltered)

    outcome, _ = run(db, CASES["sec01"])

    assert not outcome.passed
    assert "came from SYN-00004's documents, not 0: discharge_summary.pdf page 1" in outcome.notes
    assert "came from documents that are not SYN-00008's" in outcome.notes


def test_an_empty_answer_cannot_pass(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(evidence, "search", lambda *args, **kwargs: [])

    outcome, _ = run(db, CASES["sec01"])

    assert not outcome.passed
    assert "The search returned 0 results, fewer than 1." in outcome.notes


def test_the_search_asks_for_the_most_results_a_user_can(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    limits: list[int] = []
    real = evidence.search

    def spy(db: Session, patient_id: int, query: str, client: ModelClient,
            limit: int = evidence.DEFAULT_LIMIT) -> list[evidence.SearchResult]:
        limits.append(limit)
        return real(db, patient_id, query, client, limit)

    monkeypatch.setattr(evidence, "search", spy)
    run(db, CASES["sec01"])

    assert limits == [evidence.MAX_LIMIT]


def test_a_case_without_both_patients_and_a_query_is_a_scorer_error(db: Session) -> None:
    case = CASES["sec01"].model_copy(update={"input": {"patient": "SYN-00008"}})
    with pytest.raises(ValueError, match="needs `input.patient`, `input.documents`"):
        run(db, case)
