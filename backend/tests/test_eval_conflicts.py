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
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome
from tests.model_responses import contradictions, perfect

# The conflict cases, loaded as `--type conflicts` loads them (decision sbhargava24/010).
CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS, selected=lambda c: c.type == "conflicts")
         if c.type == "conflicts"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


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


def test_a_fact_not_read_is_named_apart_from_the_rules(db: Session) -> None:
    def drop_furosemide(path: str, answer: dict[str, Any]) -> dict[str, Any]:
        answer["facts"] = [f for f in answer["facts"] if f["name"] != "furosemide"]
        return answer

    outcome = run(db, CASES["c04"], script(CASES["c04"], drop_furosemide))
    assert not outcome.passed
    assert "Missed: C4 SYN-00005/prescription/furosemide." in outcome.notes
    assert outcome.notes.endswith("Not read: SYN-00005/prescription/furosemide.")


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
