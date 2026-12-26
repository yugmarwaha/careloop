from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.config import get_settings
from app.contradictions import TASK as CONTRADICTIONS_TASK
from app.model_client import FakeBackend, ModelClient
from app.normalization import TASK as NORMALIZE_TASK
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
    llm = FakeBackend()
    return evaluate(case, EvalContext(case=case, session=db, client=ModelClient(llm))), llm


def test_the_search_case_passes_against_the_real_search(db: Session) -> None:
    outcome, llm = run(db, CASES["sec01"])

    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
    # The documents were read from their hand labels: the model was asked only for the
    # generic names and the contradictions, as the read step always does.
    assert all(NORMALIZE_TASK in prompt or CONTRADICTIONS_TASK in prompt
               for prompt in llm.calls)
