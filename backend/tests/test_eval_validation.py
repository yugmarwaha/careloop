from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app import reading, worker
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
    gemini = FakeBackend()  # the shared client's Gemini: asked only for generic names
    context = EvalContext(case=case, session=db, client=ModelClient(gemini))
    return evaluate(case, context), gemini


def changed(case: Case, **expected: Any) -> Case:
    assert isinstance(case.expected, dict)
    return case.model_copy(update={"expected": {**case.expected, **expected}})


@pytest.mark.parametrize("case_id", ["val01", "val02"])
def test_each_validation_case_passes_against_the_real_checks(db: Session, case_id: str) -> None:
    outcome, gemini = run(db, CASES[case_id])

    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
    # The case's own answer stood in for Gemini's reading; the read step still asked
    # for the generic names, as the worker does.
    assert all(NORMALIZE_TASK in prompt for prompt in gemini.calls)


def test_the_units_case_fails_when_the_unit_check_lets_mcg_pass_as_mg(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(reading, "check_fact", lambda *args, **kwargs: [])

    outcome, _ = run(db, CASES["val01"])

    assert not outcome.passed
    assert "levothyroxine ended pending, not unverified." in outcome.notes
    assert ("levothyroxine has the problems [], not "
            "['The quote does not give the dose unit mg.'].") in outcome.notes


def test_the_invalid_output_case_fails_when_the_users_reason_changes(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(worker, "failure_reason", lambda document, error: "Error 500")

    outcome, _ = run(db, CASES["val02"])

    assert not outcome.passed
    assert "The document's reason was 'Error 500'" in outcome.notes


def test_an_answer_that_should_have_failed_but_was_stored_is_named(db: Session) -> None:
    case = CASES["val02"]
    assert isinstance(case.input, dict) and isinstance(CASES["val01"].input, dict)
    valid = CASES["val01"].input["answer"]  # a schema-valid answer with two facts
    case = case.model_copy(update={"input": {**case.input, "answer": valid}})

    outcome, _ = run(db, case)

    assert not outcome.passed
    assert "The document ended done, not failed." in outcome.notes
    assert "2 facts were stored, not 0." in outcome.notes
    assert "chunks were stored, not 0." in outcome.notes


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


def test_a_case_without_a_document_and_an_answer_is_a_scorer_error(db: Session) -> None:
    case = CASES["val01"].model_copy(update={"input": "data/documents/SYN-00006"})
    with pytest.raises(ValueError, match="needs `input.document` and `input.answer`"):
        run(db, case)
