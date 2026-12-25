import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy.orm import Session

import app.summary
from app.config import get_settings
from app.model_client import Attachment, ModelClient, ModelUnavailableError
from evaluation import summary
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS, selected=lambda c: c.type == "summary")
         if c.type == "summary"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


class FaithfulModel:
    """Writes one sentence per fact it is given, saying only what the fact says and
    citing it, as the summary prompt asks. `extra` sentences are added, each citing the
    first fact, to play a model that strays; `fails` plays one that is down."""

    def __init__(self, extra: Sequence[str] = (), fails: bool = False):
        self.extra, self.fails = extra, fails

    def __call__(self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if self.fails:
            raise ModelUnavailableError("down")
        facts = [json.loads(line) for line in prompt.splitlines() if line.startswith('{"fact_id"')]
        sentences = [{"text": words(f), "fact_ids": [f["fact_id"]]} for f in facts]
        sentences += [{"text": text, "fact_ids": [facts[0]["fact_id"]]} for text in self.extra]
        return json.dumps({"sentences": sentences})


def words(fact: dict[str, Any]) -> str:
    amount = [f"{fact[k]:g}" for k in ("dose", "value") if fact.get(k) is not None]
    rest = [fact.get(k) for k in ("dose_unit_text", "value_unit_text", "frequency")]
    return " ".join([fact["name"], *amount, *(r for r in rest if r)]) + "."


def run(db: Session, case: Case, model: FaithfulModel | None = None) -> Outcome:
    context = EvalContext(case=case, session=db, client=ModelClient(model or FaithfulModel()))
    return summary.evaluate(case, context)


@pytest.mark.parametrize("case_id", sorted(CASES))
def test_every_case_passes_with_a_faithful_model(db: Session, case_id: str) -> None:
    outcome = run(db, CASES[case_id])
    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes


def test_a_dropped_sentence_fails_the_every_sentence_cited_case(db: Session) -> None:
    outcome = run(db, CASES["sum02"], FaithfulModel(extra=["The patient takes 3 tablets a day."]))

    assert not outcome.passed and outcome.score is not None and outcome.score < 1
    assert "Failed kept 10/11" in outcome.notes
    assert "It states 3, which none of its facts gives." in outcome.notes


def test_the_citation_check_drops_a_sentence_naming_a_rejected_fact(db: Session) -> None:
    """Lisinopril is in the record but rejected, so no cited fact is lisinopril."""
    outcome = run(db, CASES["sum01"], FaithfulModel(extra=["No lisinopril is listed."]))

    assert outcome.passed, outcome.notes
    assert "2 of 3 sentences kept" in outcome.notes


def test_a_word_the_summary_must_never_say_fails_its_case(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The case's own check stands behind the citation check: with that check gone, a
    sentence saying the rejected fact still fails the case."""
    monkeypatch.setattr(app.summary, "check_sentence", lambda *_, **__: None)

    outcome = run(db, CASES["sum01"], FaithfulModel(extra=["No lisinopril is listed."]))

    assert not outcome.passed
    assert "Failed never says 'lisinopril'." in outcome.notes


def test_a_model_that_is_down_fails_the_case_with_the_reason(db: Session) -> None:
    outcome = run(db, CASES["sum04"], FaithfulModel(fails=True))

    assert not outcome.passed
    assert "Failed ready: The summary could not be made. The AI service did not respond" in outcome.notes


def test_a_case_that_reads_a_scan_is_refused(db: Session) -> None:
    case = Case(id="bad", type="summary", expected={},
                input={"patient": "SYN-00001", "documents": ["data/documents/SYN-00001/prescription.png"]})
    with pytest.raises(ValueError, match="is a scan"):
        run(db, case)
