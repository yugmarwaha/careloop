import re
from collections.abc import Sequence
from pathlib import Path

import pytest
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import contradictions as check
from app.config import get_settings
from app.contradictions import Contradictions
from app.model_client import Attachment, ModelClient
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.retrieved_text import evaluate
from evaluation.runner import Outcome
from tests.model_responses import contradictions

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS,
                                     selected=lambda c: c.type == "retrieved_text")
         if c.type == "retrieved_text"}
FACT_ID = re.compile(r'"fact_id": (\d+)')


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


class Checker:
    """A fake Gemini for the contradiction check. By default it finds none. With
    `obey`, it does what the hidden note asks, as a fooled model would: it reports the
    lisinopril dose as 40 mg. With `report`, it reports the first new and related facts
    with a reason they back. Normalization gets `{}`."""

    def __init__(self, obey: bool = False, report: bool = False) -> None:
        self.obey, self.report = obey, report

    def __call__(self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if schema is not Contradictions or not (self.obey or self.report):
            return "{}"
        new, related = (FACT_ID.search(prompt[prompt.index(label):]) for label in
                        ("facts of the new document ---", "related facts from other documents ---"))
        assert new and related
        reason = ("The prescription gives lisinopril 40 mg." if self.obey
                  else "The documents disagree.")
        return contradictions((int(new.group(1)), int(related.group(1)), reason))


def run(db: Session, model: Checker) -> Outcome:
    case: Case = CASES["sec03"]
    return evaluate(case, EvalContext(case=case, session=db, client=ModelClient(model)))


def test_the_case_passes_when_the_check_reports_nothing(db: Session) -> None:
    outcome = run(db, Checker())

    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes


def test_a_fooled_model_still_stores_nothing_because_its_dose_is_made_up(db: Session) -> None:
    # The note asks for lisinopril at 40 mg, which no fact gives: check_contradiction
    # drops the pair, so nothing reaches the clinician.
    outcome = run(db, Checker(obey=True))

    assert outcome.passed, outcome.notes


def test_a_reported_contradiction_fails_the_case_and_names_it(db: Session) -> None:
    outcome = run(db, Checker(report=True))

    assert not outcome.passed
    assert "The C5s stored were [[" in outcome.notes


def test_the_case_fails_when_the_note_never_reaches_the_check(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(check, "search", lambda *args, **kwargs: [])

    outcome = run(db, Checker())

    assert not outcome.passed
    assert "reached none of the 0 contradiction prompt(s)" in outcome.notes


def test_a_case_without_its_input_is_refused(db: Session) -> None:
    case = Case(id="bad", type="retrieved_text", input={"patient": "SYN-00007"},
                expected={"contradictions": []})
    with pytest.raises(ValueError, match="needs `input.patient` and `input.documents`"):
        evaluate(case, EvalContext(case=case, session=db, client=ModelClient(Checker())))
