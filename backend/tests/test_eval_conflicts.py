import json
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.contradictions import Contradictions
from app.model_client import Attachment, Backend, FakeBackend, ModelClient
from app.normalization import NORMALIZED_KINDS, alias_key
from evaluation import conflicts
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.conflicts import score
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome
from tests.model_responses import contradictions, perfect

# The conflict cases, loaded as `--type conflicts` loads them (decision sbhargava24/010).
CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS, selected=lambda c: c.type == "conflicts")
         if c.type == "conflicts"}

C1 = {"rule": "C1", "facts": ["SYN-00001/discharge_summary/metformin",
                              "SYN-00001/prescription/metformin"]}
C4 = {"rule": "C4", "facts": ["SYN-00005/lab_report/Potassium"]}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


# ---- The comparison alone ----------------------------------------------------------


def test_the_same_conflicts_in_any_order_pass() -> None:
    swapped = {"rule": "C1", "facts": list(reversed(C1["facts"]))}
    result = score([C1, C4], [C4, swapped])
    assert result.passed and result.f1 == 1.0


def test_a_missed_conflict_fails_and_is_named() -> None:
    result = score([C1, C4], [C4])
    assert not result.passed and result.f1 == pytest.approx(2 / 3)
    assert result.notes() == ("Found 1 of 2 expected conflicts, 0 unexpected. Missed: C1 "
                              "SYN-00001/discharge_summary/metformin + SYN-00001/prescription/metformin.")


def test_an_unexpected_conflict_fails_and_is_named() -> None:
    result = score([C4], [C4, C1])
    assert not result.passed
    assert "1 unexpected. Unexpected: C1 SYN-00001/discharge_summary/metformin" in result.notes()


def test_the_same_facts_under_another_rule_are_a_different_conflict() -> None:
    result = score([C1], [{**C1, "rule": "C3"}])
    assert not result.passed and result.f1 == 0.0


def test_a_decoy_passes_only_when_nothing_is_flagged() -> None:
    assert score([], []).passed and score([], []).f1 == 1.0
    result = score([], [C1])
    assert not result.passed and result.f1 == 0.0


# ---- The evaluator, end to end, with a fake Gemini ---------------------------------
# It answers each reading from the hand labels and each normalization correctly.
# `read_step` asks the model to normalize after a document's reading only when that
# document has a medication or allergy name not yet cached, so the answers interleave.

GENERIC = {"glucophage xr": ("metformin", "other"),
           "penicillin v": ("penicillin v", "penicillins"),
           "amoxicillin": ("amoxicillin", "penicillins")}
KINDS = {kind.value for kind in NORMALIZED_KINDS}


def normalized(name: str) -> dict[str, str]:
    generic, drug_class = GENERIC.get(alias_key(name), (alias_key(name), "other"))
    return {"name": name, "generic_name": generic, "drug_class": drug_class}


Change = Callable[[str, dict[str, Any]], dict[str, Any]]


def script(case: Case, change: Change | None = None) -> list[str]:
    """The model's answers to the reading and the generic names, in the order
    `read_step` asks for them. `change(path, answer)` alters one document's reading."""
    answers: list[str] = []
    cached: set[str] = set()
    assert isinstance(case.input, dict)
    for path in case.input["documents"]:
        answer = json.loads(perfect(path.removeprefix("data/")))
        if change is not None:
            answer = change(path, answer)
        answers.append(json.dumps(answer))
        names = {alias_key(f["name"]): f["name"] for f in answer["facts"] if f["kind"] in KINDS}
        new = [name for key, name in names.items() if key not in cached]
        if new:
            cached.update(names)
            answers.append(json.dumps({"answers": [normalized(n) for n in new]}))
    return answers


def finding_no_contradictions(backend: Backend) -> Backend:
    """`backend`, except that the contradiction check, whenever it asks, finds none.
    These cases score C1 to C4, and whether the check asks depends on what retrieval
    finds, so its answer is keyed on its schema rather than placed in the script."""

    def call(prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if schema is Contradictions:
            return contradictions()
        return backend(prompt, schema, files)

    return call


def run(db: Session, case: Case, answers: list[str]) -> Outcome:
    backend = FakeBackend(answers)
    client = ModelClient(backend).wrapped(finding_no_contradictions)
    context = EvalContext(case=case, session=db, client=client)
    outcome = conflicts.evaluate(case, context)
    assert len(backend.calls) == len(answers), "read_step asked a different number of times"
    return outcome


@pytest.mark.parametrize("case_id", sorted(CASES))
def test_every_case_passes_with_perfect_readings_and_names(db: Session, case_id: str) -> None:
    outcome = run(db, CASES[case_id], script(CASES[case_id]))
    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
    assert "Not read" not in outcome.notes


def on(document: str, **values: Any) -> Change:
    """Changes the named fact's values in one document's reading."""
    name = values.pop("name")

    def change(path: str, answer: dict[str, Any]) -> dict[str, Any]:
        if path.endswith(document):
            answer["facts"] = [{**f, **values} if f["name"] == name else f for f in answer["facts"]]
        return answer
    return change


def test_a_dose_read_wrong_fails_the_c1_case_and_names_the_missed_conflict(db: Session) -> None:
    # The prescription's 1000 mg read as 500 mg: the same as at discharge, so no C1.
    outcome = run(db, CASES["c01"], script(CASES["c01"], on("prescription.png", name="metformin",
                                                             dose=500, quote="metformin 500 mg")))
    assert not outcome.passed and outcome.score == 0.0
    assert ("Missed: C1 SYN-00001/discharge_summary/metformin + SYN-00001/prescription/metformin."
            in outcome.notes)


def test_a_fact_not_read_is_named_apart_from_the_rules(db: Session) -> None:
    def drop_furosemide(path: str, answer: dict[str, Any]) -> dict[str, Any]:
        answer["facts"] = [f for f in answer["facts"] if f["name"] != "furosemide"]
        return answer

    outcome = run(db, CASES["c04"], script(CASES["c04"], drop_furosemide))
    assert not outcome.passed
    assert "Missed: C4 SYN-00005/prescription/furosemide." in outcome.notes
    assert outcome.notes.endswith("Not read: SYN-00005/prescription/furosemide.")


def test_a_flag_on_the_decoy_names_the_facts_as_read(db: Session) -> None:
    # Glucophage XR read at 1000 mg: now a real C1 against metformin 500 mg.
    outcome = run(db, CASES["c05"], script(CASES["c05"], on("discharge_summary.pdf",
                                                             name="Glucophage XR", dose=1000)))
    assert not outcome.passed and outcome.score == 0.0
    assert ("Unexpected: C1 SYN-00002/discharge_summary/Glucophage XR + "
            "SYN-00002/prescription/metformin." in outcome.notes)


def test_a_fact_the_labels_lack_is_named_as_read(db: Session) -> None:
    # An invented furosemide with no dose on SYN-00002's prescription is a C4 of its own.
    def invent(path: str, answer: dict[str, Any]) -> dict[str, Any]:
        if path.endswith("prescription.pdf"):
            answer["facts"].append({"kind": "medication", "name": "furosemide", "frequency": "once daily",
                                    "active": True, "quote": "furosemide once daily", "page": 1,
                                    "confidence": 0.9})
        return answer

    outcome = run(db, CASES["c05"], script(CASES["c05"], invent))
    assert not outcome.passed
    assert ("Unexpected: C4 SYN-00002/prescription/furosemide (not in the labels)."
            in outcome.notes)
