from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.config import get_settings
from app.model_client import FakeBackend, ModelClient
from app.normalization import TASK as NORMALIZE_TASK
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.validation import evaluate

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS,
                                     selected=lambda c: c.type == "validation")
         if c.type == "validation"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


def run(db: Session, case: Case) -> tuple[Any, FakeBackend]:
    llm = FakeBackend()  # the shared client's model: asked only for generic names
    context = EvalContext(case=case, session=db, client=ModelClient(llm))
    return evaluate(case, context), llm


def changed(case: Case, **expected: Any) -> Case:
    assert isinstance(case.expected, dict)
    return case.model_copy(update={"expected": {**case.expected, **expected}})


@pytest.mark.parametrize("case_id", ["val01", "val02"])
def test_each_validation_case_passes_against_the_real_checks(db: Session, case_id: str) -> None:
    outcome, llm = run(db, CASES[case_id])

    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
    # The case's own answer stood in for the model's reading; the read step still asked
    # for the generic names, as the worker does.
    assert all(NORMALIZE_TASK in prompt for prompt in llm.calls)


def test_a_fact_the_case_expects_but_the_reading_missed_is_named(db: Session) -> None:
    case = changed(CASES["val01"], facts=[
        *CASES["val01"].expected["facts"],
        {"name": "metformin", "status": "pending", "problems": []}])

    outcome, _ = run(db, case)

    assert not outcome.passed
    assert "No fact named metformin was stored." in outcome.notes


def test_a_fact_the_case_does_not_expect_is_named(db: Session) -> None:
    case = changed(CASES["val01"], facts=CASES["val01"].expected["facts"][:1])

    outcome, _ = run(db, case)

    assert not outcome.passed
    assert "levothyroxine was stored but the case does not expect it." in outcome.notes
