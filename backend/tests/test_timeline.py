from datetime import UTC, date, datetime
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.fact_review import approve, correct, reject
from app.facts import ExtractedFact, Fact, FactKind, FactValues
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


def test_another_patients_facts_never_appear(record: Session) -> None:
    names = [f.values.name for e in timeline(record, 1) for f in e.facts]

    assert "LDL" not in names
    assert [e.filename for e in timeline(record, 2)] == ["other_patient.pdf"]
