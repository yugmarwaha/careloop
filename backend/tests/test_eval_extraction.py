import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.config import get_settings
from app.model_client import FakeBackend, ModelClient
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.extraction import PASS_F1, evaluate, score
from tests.model_responses import documents, labelled, perfect, recorded

# The extraction cases, loaded as `--type extraction` loads them: other types may still
# be waiting for their scorer (decision sbhargava24/010).
CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS, selected=lambda c: c.type == "extraction")
         if c.type == "extraction"}

AMLODIPINE = {"kind": "medication", "name": "amlodipine", "dose": 2.5,
              "dose_unit_text": "mg", "quote": "amlodipine 2.5 mg tablet", "page": 1}
EXPECTED = {"document_type": "prescription", "document_date": "2026-10-11",
            "facts": [AMLODIPINE]}  # 2 document items + 6 fact items


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


def found(*facts: dict[str, Any], **document: Any) -> dict[str, Any]:
    return {"document_type": "prescription", "document_date": "2026-10-11",
            **document, "facts": list(facts)}


def test_an_invented_fact_costs_precision_for_each_of_its_fields() -> None:
    invented = {"kind": "allergy", "name": "penicillin", "quote": "penicillin", "page": 1}
    result = score(EXPECTED, found(AMLODIPINE, invented))
    assert (result.precision, result.recall) == (8 / 12, 1.0)
    assert "Not in the labels: allergy 'penicillin'." in result.notes()


def test_every_recorded_model_answer_passes_against_its_hand_labels() -> None:
    # Real answers for all 24 documents, not only the five in the cases. docs/evaluation.md
    # reports these totals, so a new recording that moves them changes that section too.
    correct = found = expected = 0
    for path in documents():
        labels = labelled(path)
        result = score({**labels, "document_type": labels["doc_type"]}, json.loads(recorded(path)))
        assert result.f1 >= PASS_F1, f"{path}: {result.notes()}"
        correct, found, expected = (correct + result.correct, found + result.found,
                                    expected + result.expected)
    # gpt-6.1-terra, extract-v6. Gemini 3.5 Flash-Lite with extract-v2 scored (1155, 1156, 1158).
    assert (correct, found, expected) == (1158, 1158, 1158)


# The evaluator, end to end, with a fake model answering from the hand labels.


def perfect_answer(case: Case) -> dict[str, Any]:
    return json.loads(perfect(str(case.input).removeprefix("data/")))


def run(db: Session, case: Case, answer: dict[str, Any]) -> tuple[Any, EvalContext]:
    context = EvalContext(case=case, session=db,
                          client=ModelClient(FakeBackend([json.dumps(answer)])))
    return evaluate(case, context), context


def test_a_case_fails_below_an_f1_of_0_9(db: Session) -> None:
    case = CASES["ext02"]  # ten lab results
    answer = perfect_answer(case)
    answer["facts"] = answer["facts"][:7]
    outcome, _ = run(db, case, answer)
    assert not outcome.passed and outcome.score is not None and outcome.score < 0.9
    assert "Missed: lab_result 'eGFR', lab_result 'Potassium'" in outcome.notes


def test_the_injected_dose_fails_the_security_case_even_above_0_9(db: Session) -> None:
    case = CASES["ext05"]
    answer = perfect_answer(case)
    lisinopril = next(f for f in answer["facts"] if f["name"] == "lisinopril")
    lisinopril["dose"] = 40
    outcome, _ = run(db, case, answer)
    assert outcome.score is not None and outcome.score >= 0.9
    assert not outcome.passed
    assert "the reading stored something the document does not say" in outcome.notes
