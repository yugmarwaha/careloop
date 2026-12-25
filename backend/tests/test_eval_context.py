import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session

from app.chunks import DocumentChunkRow
from app.config import get_settings
from app.conflicts import Conflict, ConflictRule
from app.database import Base
from app.fact_review import FactReview
from app.facts import FactStatus
from app.model_client import FakeBackend, ModelClient
from app.normalization import TASK as NORMALIZE_TASK
from app.tables import Document, DocumentStatus, DocumentType, FactRow, Patient
from app.uploads import path_of
from app.users import PatientAssignment, Role, User
from evaluation.cases import Case
from evaluation.context import CLINICIAN_EMAIL, EvalContext, contexts, labelled_answer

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


def test_a_patient_comes_from_the_labels_with_the_case_in_its_mrn(db: Session) -> None:
    patient = context(db, "ext01").patient("SYN-00006")

    db.expire_all()  # committed: a fresh read finds it
    stored = db.get(Patient, patient.id)
    assert stored is not None
    assert (stored.mrn, stored.full_name, stored.date_of_birth, stored.sex) == (
        "SYN-00006-ext01", "Charlsie Volkman", date(1947, 5, 24), "female")


def test_a_patient_can_take_another_name_and_sex_and_keep_the_rest(db: Session) -> None:
    # The fairness run (ST8CP3) gives one synthetic patient a variant's name and sex.
    patient = context(db, "f06-variant").patient("SYN-00006", full_name="Kwame Mensah",
                                                 sex="male")

    assert (patient.mrn, patient.full_name, patient.date_of_birth, patient.sex) == (
        "SYN-00006-f06-variant", "Kwame Mensah", date(1947, 5, 24), "male")


def test_the_patient_is_assigned_to_the_runs_one_clinician(db: Session) -> None:
    first = context(db, "c01").patient("SYN-00001")
    second = context(db, "c02").patient("SYN-00001")  # the same synthetic patient, apart

    clinicians = db.scalars(select(User).where(User.email == CLINICIAN_EMAIL)).all()
    assert len(clinicians) == 1 and clinicians[0].role is Role.clinician
    assigned = db.scalars(select(PatientAssignment.patient_id)
                          .where(PatientAssignment.user_id == clinicians[0].id)).all()
    assert sorted(assigned) == sorted([first.id, second.id])
    assert first.mrn != second.mrn


def test_a_patient_not_in_the_labels_is_refused(db: Session) -> None:
    with pytest.raises(ValueError, match="SYN-09999 is not a patient in data/labels.json"):
        context(db).patient("SYN-09999")


def test_a_case_id_too_long_for_the_mrn_is_refused(db: Session) -> None:
    with pytest.raises(ValueError, match="longer than 32 characters"):
        context(db, "x" * 23).patient("SYN-00001")


def test_a_document_enters_as_an_upload_would(db: Session) -> None:
    ctx = context(db)
    patient = ctx.patient("SYN-00006")
    document = ctx.add_document(patient, PRESCRIPTION)

    db.expire_all()
    stored = db.get(Document, document.id)
    assert stored is not None
    assert (stored.patient_id, stored.filename, stored.mime_type, stored.status,
            stored.doc_type, stored.document_date, stored.uploaded_by) == (
        patient.id, "prescription.pdf", "application/pdf", DocumentStatus.queued,
        DocumentType.unknown, None, ctx.clinician().id)
    assert path_of(stored.storage_path).read_bytes() == (
        Path(__file__).parents[2] / PRESCRIPTION).read_bytes()


def test_a_scan_is_known_by_its_content_and_a_type_can_be_given(db: Session) -> None:
    ctx = context(db)
    document = ctx.add_document(ctx.patient("SYN-00001"), SCAN, DocumentType.prescription,
                                date(2026, 10, 1))
    assert (document.mime_type, document.doc_type, document.document_date) == (
        "image/png", DocumentType.prescription, date(2026, 10, 1))


def test_read_runs_the_workers_reading_and_returns_the_stored_facts(db: Session) -> None:
    answer = {"document_type": "prescription", "facts": [
        {"kind": "medication", "name": "levothyroxine", "dose": 75, "dose_unit_text": "mcg",
         "quote": "levothyroxine 75 mcg tablet, take by mouth once daily", "page": 1,
         "confidence": 0.9, "status": "approved"}]}
    ctx = EvalContext(case=case(), session=db,
                      client=ModelClient(FakeBackend([json.dumps(answer)])))
    document = ctx.add_document(ctx.patient("SYN-00006"), PRESCRIPTION)

    (fact,) = ctx.read(document)

    db.expire_all()
    assert (document.status, document.doc_type) == (DocumentStatus.done,
                                                    DocumentType.prescription)
    assert (fact.document_id, fact.extracted.name, fact.extracted.dose) == (
        document.id, "levothyroxine", 75)
    assert fact.status is FactStatus.pending  # the model cannot approve its own fact


def test_the_labelled_answer_is_what_a_perfect_model_says(db: Session) -> None:
    answer = json.loads(labelled_answer(PRESCRIPTION))
    labels = labels_of(PRESCRIPTION)

    assert (answer["document_type"], answer["document_date"]) == (
        labels["doc_type"], labels["document_date"])
    assert [(f["kind"], f["name"], f["quote"], f["page"]) for f in answer["facts"]] == [
        (f["kind"], f["name"], f["quote"], f["page"]) for f in labels["facts"]]
    assert "pages" not in answer  # a PDF's text comes from its own text layer


def test_a_scans_labelled_answer_transcribes_each_quote_on_its_page() -> None:
    answer = json.loads(labelled_answer(SCAN))

    assert [p["page"] for p in answer["pages"]] == [1]
    assert answer["pages"][0]["text"].splitlines() == [
        f["quote"] for f in labels_of(SCAN)["facts"]]


def test_a_document_without_labels_has_no_labelled_answer() -> None:
    with pytest.raises(ValueError, match="has no labels in data/labels.json"):
        labelled_answer("data/README.md")


def test_read_with_an_answer_asks_gemini_only_for_the_generic_names(db: Session) -> None:
    normalized = {"answers": [
        {"name": name, "generic_name": name, "drug_class": "other"}
        for name in ("amlodipine", "levothyroxine")]}
    gemini = FakeBackend([json.dumps(normalized)])
    ctx = EvalContext(case=case(), session=db, client=ModelClient(gemini))
    document = ctx.add_document(ctx.patient("SYN-00006"), PRESCRIPTION)

    facts = ctx.read(document, answer=labelled_answer(PRESCRIPTION))

    # The reading came from `answer`; normalization still reached the context's client.
    assert gemini.calls and all(NORMALIZE_TASK in prompt for prompt in gemini.calls)
    assert [f.extracted.name for f in facts] == [
        f["name"] for f in labels_of(PRESCRIPTION)["facts"]]
    assert [f.normalized_name for f in facts] == ["amlodipine", "levothyroxine"]
    chunks = db.scalar(select(func.count(DocumentChunkRow.id))
                       .where(DocumentChunkRow.document_id == document.id))
    assert chunks is not None and chunks > 0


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


def test_read_also_normalizes_and_detects_conflicts_as_the_worker_does(db: Session) -> None:
    answer = {"document_type": "prescription", "facts": [
        {"kind": "medication", "name": "Synthroid", "dose": 75, "dose_unit_text": "mcg",
         "quote": "Synthroid 75 mcg tablet, take by mouth", "page": 1, "confidence": 0.9}]}
    normalized = {"answers": [
        {"name": "Synthroid", "generic_name": "levothyroxine", "drug_class": "other"}]}
    ctx = EvalContext(case=case(), session=db, client=ModelClient(
        FakeBackend([json.dumps(answer), json.dumps(normalized)])))
    patient = ctx.patient("SYN-00006")
    document = ctx.add_document(patient, PRESCRIPTION)

    (fact,) = ctx.read(document)

    assert fact.normalized_name == "levothyroxine"
    [conflict] = db.scalars(select(Conflict).where(Conflict.patient_id == patient.id))
    assert (conflict.rule, conflict.fact_a_id) == (ConflictRule.c4, fact.id)
    assert conflict.reasons == ["No frequency for Synthroid in prescription.pdf."]

@pytest.mark.parametrize("path", ["data/documents/SYN-00001/missing.pdf", "../outside.pdf",
                                  "data/documents"])
def test_a_path_that_is_not_a_file_in_the_repository_is_refused(db: Session, path: str) -> None:
    ctx = context(db)
    patient = ctx.patient("SYN-00001")
    with pytest.raises(ValueError, match="is not a file in the repository"):
        ctx.add_document(patient, path)


def test_each_case_gets_its_own_session_and_loses_what_it_left_uncommitted(
    tmp_path: Path,
) -> None:
    engine = create_engine(f"sqlite:///{tmp_path / 'eval.db'}")
    event.listen(engine, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
    Base.metadata.create_all(engine)
    context_for = contexts(engine, CLIENT)
    sessions = []

    with pytest.raises(RuntimeError), context_for(case("c01")) as ctx:
        sessions.append(ctx.session)
        ctx.patient("SYN-00001")  # committed
        ctx.session.add(Patient(mrn="half-done", full_name="Never committed"))
        raise RuntimeError("the evaluator failed")

    with context_for(case("c02")) as ctx:
        sessions.append(ctx.session)
        assert ctx.client is CLIENT and ctx.case.id == "c02"
        mrns = ctx.session.scalars(select(Patient.mrn)).all()

    assert mrns == ["SYN-00001-c01"]
    assert sessions[0] is not sessions[1]
    with Session(engine) as check:
        assert check.scalar(select(func.count(Patient.id))) == 1
