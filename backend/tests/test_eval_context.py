import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.fact_review import FactReview
from app.facts import FactStatus
from app.model_client import FakeBackend, ModelClient
from app.tables import DocumentStatus, FactRow
from evaluation.cases import Case
from evaluation.context import EvalContext, labelled_answer

CLIENT = ModelClient(FakeBackend())
PRESCRIPTION = "data/documents/SYN-00006/prescription.pdf"
SCAN = "data/documents/SYN-00001/prescription.png"
LABELS = json.loads((Path(__file__).parents[2] / "data" / "labels.json").read_text())


def labels_of(path: str) -> dict[str, Any]:
    return next(d for d in LABELS["documents"] if f"data/{d['path']}" == path)


def case(id: str = "c01") -> Case:
    return Case(id=id, type="conflicts", input="data/documents/SYN-00001", expected=[])


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()
    return tmp_path / "uploads"


def context(db: Session, id: str = "c01") -> EvalContext:
    return EvalContext(case=case(id), session=db, client=CLIENT)


def test_a_patient_not_in_the_labels_is_refused(db: Session) -> None:
    with pytest.raises(ValueError, match="SYN-09999 is not a patient in data/labels.json"):
        context(db).patient("SYN-09999")


def test_missing_or_out_of_repository_documents_are_refused(db: Session) -> None:
    ctx = context(db)
    patient = ctx.patient("SYN-00001")
    for path in ["data/documents/SYN-00001/missing.pdf", "../outside.pdf", "data/documents"]:
        with pytest.raises(ValueError, match="is not a file in the repository"):
            ctx.add_document(patient, path)
    with pytest.raises(ValueError, match="has no labels in data/labels.json"):
        labelled_answer("data/README.md")


@pytest.mark.parametrize("path", [PRESCRIPTION, SCAN])
def test_add_approved_stores_the_labelled_facts_approved_by_the_clinician(
    db: Session, path: str
) -> None:
    ctx = context(db)
    patient = ctx.patient(labels_of(path)["mrn"])

    document, facts = ctx.add_approved(patient, path)

    rows = db.scalars(select(FactRow).where(FactRow.document_id == document.id)).all()
    assert len(facts) == len(rows) == len(labels_of(path)["facts"])
    assert {row.status for row in rows} == {FactStatus.approved}
    assert all(f.status is FactStatus.approved for f in facts)
    reviewers = db.scalars(select(FactReview.reviewed_by)
                           .where(FactReview.fact_id.in_([r.id for r in rows]))).all()
    assert set(reviewers) == {ctx.clinician().id}
    assert document.status is DocumentStatus.done
