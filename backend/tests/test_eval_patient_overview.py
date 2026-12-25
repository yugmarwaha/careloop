"""The `patient_overview` evaluator (`evaluation/patient_overview.py`) with a fake Gemini.

The readings come from the hand labels through `EvalContext.read`; the fake answers the
generic names, finds no contradictions, and writes the overview: one plain sentence per
fact it is given ("Your records list metformin."), citing it, plus any `extra`, each
citing the facts it names."""

import json
from collections.abc import Sequence
from pathlib import Path

import pytest
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.summary
from app.config import get_settings
from app.conflicts import Conflict, ConflictStatus
from app.contradictions import Contradictions
from app.model_client import Attachment, ModelClient
from app.normalization import Normalization, alias_key
from app.summary import SummaryDraft
from evaluation import patient_overview
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext, labelled_document
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome
from tests.model_responses import contradictions

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS,
                                     selected=lambda c: c.type == "patient_overview")
         if c.type == "patient_overview"}

# Penicillin V and amoxicillin share a class only through normalization (case c02's C2).
CLASSES = {"penicillin v": "penicillins", "amoxicillin": "penicillins"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


def every_name(case: Case) -> list[str]:
    assert isinstance(case.input, dict)
    return [f["name"] for path in case.input["documents"]
            for f in labelled_document(path)["facts"]]


class OverviewModel:
    """Answers each call by its schema. Normalization gives every name its own generic
    name (answers for names not asked about are ignored); `extra` sentences are added to
    the overview, each citing the facts it names."""

    def __init__(self, names: list[str], extra: Sequence[str] = ()):
        self.names, self.extra = names, extra

    def __call__(self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if schema is Normalization:
            return json.dumps({"answers": [
                {"name": n, "generic_name": alias_key(n), "drug_class": CLASSES.get(alias_key(n), "other")}
                for n in self.names]})
        if schema is Contradictions:
            return contradictions()
        assert schema is SummaryDraft, schema
        facts = [json.loads(line) for line in prompt.splitlines() if line.startswith('{"fact_id"')]
        sentences = [{"text": f"Your records list {f['name']}.", "fact_ids": [f["fact_id"]]}
                     for f in facts]
        for text in self.extra:  # each cites the facts it names, so the citation check passes it
            named = [f["fact_id"] for f in facts if f["name"].casefold() in text.casefold()]
            sentences.append({"text": text, "fact_ids": named or [facts[0]["fact_id"]]})
        return json.dumps({"sentences": sentences})


def run(db: Session, case: Case, extra: Sequence[str] = ()) -> Outcome:
    client = ModelClient(OverviewModel(every_name(case), extra), sleep=lambda _: None)
    return patient_overview.evaluate(case, EvalContext(case=case, session=db, client=client))


@pytest.mark.parametrize("case_id", sorted(CASES))
def test_every_case_passes_with_a_faithful_model(db: Session, case_id: str) -> None:
    outcome = run(db, CASES[case_id])
    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes


def test_sentences_the_checks_drop_fail_the_kept_share(db: Session) -> None:
    """Advice and an order are dropped before the patient could read them, which costs
    po01 its share of kept sentences."""
    extra = ["You should take metformin with food.", "Your dose of metformin should be doubled.",
             "Double every dose of metformin."]
    outcome = run(db, CASES["po01"], extra)

    assert not outcome.passed and outcome.score is not None and outcome.score < 1
    assert "Kept 10 of 13 sentences" in outcome.notes
    assert 'It gives advice ("you should")' in outcome.notes
    assert 'It does not speak to the patient as "you" or "your".' in outcome.notes


def test_advice_that_slips_past_the_checks_fails_the_case(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The evaluator checks the kept sentences for advice itself, so a plain-sentence
    check that let one through would show here."""
    monkeypatch.setattr(app.summary, "check_plain_sentence", lambda text, names: None)

    outcome = run(db, CASES["po02"], ["You should take clopidogrel every day."])

    assert not outcome.passed
    assert "Kept sentences give advice" in outcome.notes
    assert "you should" in outcome.notes


def test_a_case_fails_when_approval_is_not_blocked_as_expected(db: Session) -> None:
    """po02's record has no open conflict, so expecting a blocked approval fails."""
    case = CASES["po02"].model_copy(update={"expected": {"approval_blocked": True}})

    outcome = run(db, case)

    assert not outcome.passed
    assert "Approval blocked is False, not True: []." in outcome.notes


def test_a_sentence_naming_a_rejected_fact_never_reaches_the_patient(db: Session) -> None:
    """It cites clopidogrel only and names lisinopril, which the clinician rejected, so the
    citation check drops it and po02 still never says lisinopril."""
    outcome = run(db, CASES["po02"], ["Your records list lisinopril and clopidogrel."])

    assert outcome.passed, outcome.notes
    assert "2 of 3 sentences kept" in outcome.notes


def test_po03_is_blocked_by_the_c2_conflict(db: Session) -> None:
    case = CASES["po03"]
    context = EvalContext(case=case, session=db,
                          client=ModelClient(OverviewModel(every_name(case)), sleep=lambda _: None))
    assert patient_overview.evaluate(case, context).passed

    rules = {c.rule.value for c in db.scalars(select(Conflict).where(Conflict.status == ConflictStatus.open))}
    assert "C2" in rules, rules
