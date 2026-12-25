from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth import SESSION_COOKIE, start_session
from app.fact_review import approve, correct, reject
from app.facts import ExtractedFact, Fact, FactKind, FactStatus, FactValues
from app.main import app as api
from app.tables import Document, DocumentType, ExtractionRunRow, FactRow, Patient
from app.timeline import timeline
from app.users import PatientAssignment, Role, User

NURSE, CLINICIAN, ADMIN, OTHER_NURSE = 1, 2, 3, 4


def extracted(kind: FactKind, name: str, **values: Any) -> ExtractedFact:
    return ExtractedFact(kind=kind, name=name, quote=name, page=1, confidence=0.9, **values)


@pytest.fixture
def record(db: Session) -> Session:
    """Patient 1 with three documents, uploaded in this order:

    - 1, a discharge summary dated 14 Sep 2026;
    - 2, a lab report dated 20 Oct 2026, with nothing reviewed yet;
    - 3, a prescription with no date, uploaded 5 Oct 2026.

    Patient 2 has a document of its own, which never shows on patient 1's timeline."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
             role=Role.nurse, password_hash="x"),
        User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
             role=Role.clinician, password_hash="x"),
        User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
             role=Role.admin, password_hash="x"),
        User(id=OTHER_NURSE, email="tlee@clinic.example", full_name="Tom Lee",
             role=Role.nurse, password_hash="x"),
    ])
    db.flush()
    db.add_all([
        PatientAssignment(user_id=NURSE, patient_id=1),
        PatientAssignment(user_id=CLINICIAN, patient_id=1),
        PatientAssignment(user_id=OTHER_NURSE, patient_id=2),
    ])
    documents = [
        (1, 1, "discharge_lakeview.pdf", DocumentType.discharge_summary, date(2026, 9, 14)),
        (2, 1, "labs_1020.pdf", DocumentType.lab_report, date(2026, 10, 20)),
        (3, 1, "rx_northside.jpg", DocumentType.prescription, None),
        (4, 2, "other_patient.pdf", DocumentType.lab_report, date(2026, 1, 1)),
    ]
    for doc_id, patient_id, name, doc_type, day in documents:
        db.add(Document(id=doc_id, patient_id=patient_id, filename=name,
                        mime_type="application/pdf", storage_path=f"{patient_id}/{doc_id}.pdf",
                        doc_type=doc_type, document_date=day, uploaded_by=NURSE,
                        created_at=datetime(2026, 10, doc_id + 2, 9, tzinfo=UTC)))
        db.flush()
        db.add(ExtractionRunRow(id=doc_id, document_id=doc_id, model_name="m",
                                prompt_version="v1"))
    db.flush()
    facts = [
        # (id, document, fact)
        (1, 1, extracted(FactKind.medication, "metformin", dose=500, dose_unit_text="mg",
                         frequency="twice daily")),
        (2, 1, extracted(FactKind.allergy, "penicillin")),
        (3, 1, extracted(FactKind.diagnosis, "type 2 diabetes")),
        (4, 1, extracted(FactKind.diagnosis, "gout")),  # rejected below
        (5, 2, extracted(FactKind.lab_result, "HbA1c", value=8.1, value_unit_text="%")),
        (6, 2, extracted(FactKind.lab_result, "potassium", value=4.3)),
        (7, 3, extracted(FactKind.medication, "amoxicillin", dose=500, dose_unit_text="mg")),
        (8, 4, extracted(FactKind.lab_result, "LDL", value=132, value_unit_text="mg/dL")),
    ]
    for fact_id, doc_id, values in facts:
        patient_id = 2 if doc_id == 4 else 1
        db.add(FactRow.from_fact(Fact(id=fact_id, run_id=doc_id, document_id=doc_id,
                                      patient_id=patient_id, extracted=values)))
    db.commit()

    clinician = db.get(User, CLINICIAN)
    assert clinician is not None
    for fact_id in (1, 2, 3, 7, 8):
        approve(db, clinician, row(db, fact_id))
    reject(db, clinician, row(db, 4))
    correct(db, clinician, row(db, 1), FactValues(
        kind=FactKind.medication, name="metformin", dose=1000, dose_unit_text="mg",
        frequency="once daily"))
    return db


def row(db: Session, fact_id: int) -> FactRow:
    found = db.get(FactRow, fact_id)
    assert found is not None
    return found


def test_entries_are_documents_oldest_first_with_undated_ones_placed_by_upload(
    record: Session,
) -> None:
    entries = timeline(record, 1)

    assert [(e.filename, e.date, e.dated_by) for e in entries] == [
        ("discharge_lakeview.pdf", date(2026, 9, 14), "document"),
        ("rx_northside.jpg", date(2026, 10, 5), "upload"),
        ("labs_1020.pdf", date(2026, 10, 20), "document"),
    ]


def test_an_entry_shows_accepted_facts_only_with_corrections_in_use(record: Session) -> None:
    discharge = timeline(record, 1)[0]

    assert [(f.kind, f.values.name) for f in discharge.facts] == [
        (FactKind.diagnosis, "type 2 diabetes"),  # gout was rejected
        (FactKind.allergy, "penicillin"),
        (FactKind.medication, "metformin"),
    ]
    metformin = discharge.facts[2]
    assert metformin.corrected is True
    assert (metformin.values.dose, metformin.values.frequency) == (1000, "once daily")
    assert discharge.waiting_count == 0


def test_a_document_with_only_waiting_facts_is_listed_with_their_count(record: Session) -> None:
    labs = timeline(record, 1)[2]

    assert labs.facts == []
    assert labs.waiting_count == 2


def test_unverified_facts_count_as_waiting(record: Session) -> None:
    row(record, 5).status = FactStatus.unverified
    record.commit()

    assert timeline(record, 1)[2].waiting_count == 2


def test_a_document_whose_facts_are_all_rejected_is_left_out(record: Session) -> None:
    clinician = record.get(User, CLINICIAN)
    assert clinician is not None
    reject(record, clinician, row(record, 7))

    assert "rx_northside.jpg" not in [e.filename for e in timeline(record, 1)]


def test_a_patient_with_no_facts_has_an_empty_timeline(record: Session) -> None:
    record.add(Patient(id=3, mrn="SYN-00001", full_name="New Patient"))
    record.commit()

    assert timeline(record, 3) == []


def test_another_patients_facts_never_appear(record: Session) -> None:
    names = [f.values.name for e in timeline(record, 1) for f in e.facts]

    assert "LDL" not in names
    assert [e.filename for e in timeline(record, 2)] == ["other_patient.pdf"]


# --- the endpoint ------------------------------------------------------------------


@pytest.fixture
def client_as(
    record: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int], TestClient]:
    def make(user_id: int) -> TestClient:
        user = record.get(User, user_id)
        assert user is not None
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(record, user))
        return client

    return make


@pytest.mark.parametrize("user_id", [NURSE, CLINICIAN])
def test_assigned_staff_get_the_timeline(
    client_as: Callable[[int], TestClient], user_id: int
) -> None:
    response = client_as(user_id).get("/patients/1/timeline")

    assert response.status_code == 200
    body = response.json()
    assert [e["filename"] for e in body] == [
        "discharge_lakeview.pdf", "rx_northside.jpg", "labs_1020.pdf",
    ]
    assert body[0]["date"] == "2026-09-14"
    assert body[0]["facts"][2]["values"]["dose"] == 1000
    assert body[2]["waiting_count"] == 2


