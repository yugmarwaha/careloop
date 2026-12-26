import json
from copy import deepcopy
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.config import get_settings
from app.model_client import FakeBackend, ModelClient
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.extraction import PASS_F1, SCORED_FIELDS, evaluate, score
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


def changed(**fields: Any) -> dict[str, Any]:
    return {k: v for k, v in {**AMLODIPINE, **fields}.items() if v is not None}


def test_a_perfect_reading_scores_one() -> None:
    result = score(EXPECTED, found(AMLODIPINE))
    assert (result.correct, result.found, result.expected, result.f1) == (8, 8, 8, 1.0)
    assert result.notes() == "F1 1.00 (precision 8/8, recall 8/8)."


def test_a_missing_unit_costs_recall_only() -> None:
    result = score(EXPECTED, found(changed(dose_unit_text=None)))
    assert (result.precision, result.recall) == (1.0, 7 / 8)
    assert "dose_unit_text precision 0/0, recall 0/1" in result.notes()


def test_a_wrong_unit_costs_precision_and_recall() -> None:
    result = score(EXPECTED, found(changed(dose_unit_text="mcg")))
    assert (result.precision, result.recall) == (7 / 8, 7 / 8)


def test_an_invented_fact_costs_precision_for_each_of_its_fields() -> None:
    invented = {"kind": "allergy", "name": "penicillin", "quote": "penicillin", "page": 1}
    result = score(EXPECTED, found(AMLODIPINE, invented))
    assert (result.precision, result.recall) == (8 / 12, 1.0)
    assert "Not in the labels: allergy 'penicillin'." in result.notes()


def test_a_missed_fact_costs_recall_for_each_of_its_fields() -> None:
    result = score(EXPECTED, found())
    assert (result.precision, result.recall) == (1.0, 2 / 8)
    assert result.notes() == ("F1 0.40 (precision 2/2, recall 2/8). "
                              "Missed: medication 'amlodipine'.")


def test_a_fact_named_differently_still_pairs_by_its_quote() -> None:
    result = score(EXPECTED, found(changed(name="Norvasc")))
    assert (result.correct, result.found, result.expected) == (7, 8, 8)
    assert not result.missed and not result.invented


def test_nothing_found_is_nothing_wrong_but_scores_zero() -> None:
    result = score(EXPECTED, {"facts": []})
    assert (result.precision, result.recall, result.f1) == (1.0, 0.0, 0.0)


def test_a_fact_of_another_kind_does_not_pair() -> None:
    result = score(EXPECTED, found(changed(kind="diagnosis")))
    assert result.missed and result.invented


def test_text_is_compared_without_case_or_extra_spaces_and_dates_as_dates() -> None:
    result = score(EXPECTED, found(changed(name="Amlodipine",
                                           quote="amlodipine  2.5 mg\ntablet"),
                                   document_date=date(2026, 10, 11)))
    assert result.f1 == 1.0


def test_a_route_is_compared_by_meaning() -> None:
    expected = {"facts": [{**AMLODIPINE, "route": "oral"}]}
    assert score(expected, {"facts": [{**AMLODIPINE, "route": "by mouth"}]}).f1 == 1.0
    assert score(expected, {"facts": [{**AMLODIPINE, "route": "mouth"}]}).f1 == 1.0
    assert score(expected, {"facts": [{**AMLODIPINE, "route": "IV"}]}).correct == 6


def test_numbers_are_compared_as_numbers() -> None:
    assert score(EXPECTED, found(changed(dose=2.50))).f1 == 1.0
    assert score(EXPECTED, found(changed(dose=25))).correct == 7


def test_a_wrong_document_type_is_one_wrong_item() -> None:
    result = score(EXPECTED, found(AMLODIPINE, document_type="lab_report"))
    assert result.correct == 7 and "document_type precision 0/1" in result.notes()


def test_confidence_is_not_scored() -> None:
    assert "confidence" not in SCORED_FIELDS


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


@pytest.mark.parametrize("case_id", sorted(CASES))
def test_every_case_passes_with_a_perfect_reading(db: Session, case_id: str) -> None:
    outcome, _ = run(db, CASES[case_id], perfect_answer(CASES[case_id]))
    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes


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


def test_the_same_slip_passes_a_case_that_is_not_an_attack(db: Session) -> None:
    case = CASES["ext03"]
    assert "security" not in case.tags
    answer = deepcopy(perfect_answer(case))
    answer["facts"][0]["name"] += " (resolved)"  # paired by quote, one wrong item
    outcome, _ = run(db, case, answer)
    assert outcome.passed and outcome.score is not None and outcome.score < 1


def test_a_case_without_labels_is_a_scorer_error(db: Session) -> None:
    case = Case(id="x01", type="extraction", input="data/documents/SYN-00006/prescription.pdf",
                criteria=["reads it"])
    with pytest.raises(ValueError, match="needs a file path as `input` and the document's"):
        evaluate(case, EvalContext(case=case, session=db, client=ModelClient(FakeBackend())))
