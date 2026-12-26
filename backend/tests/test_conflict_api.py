from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.facts import ExtractedFact, Fact, FactKind
from app.main import app as api
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import PatientAssignment, Role, User

# Patient 1 is assigned to the nurse and the clinician; patient 2 to the other clinician.
NURSE, CLINICIAN, ADMIN, OTHER_CLINICIAN = 1, 2, 3, 4
C1_REASON = "Dose: 500 mg in discharge.pdf, 1000 mg in rx.pdf"


def metformin(dose: float) -> ExtractedFact:
    return ExtractedFact(kind=FactKind.medication, name="metformin", dose=dose,
                         dose_unit_text="mg", frequency="BID", route="oral",
                         quote=f"Metformin {dose:g} mg twice daily", page=1, confidence=0.9)


PENICILLIN = ExtractedFact(kind=FactKind.allergy, name="penicillin", reaction="rash",
                           quote="Penicillin (rash)", page=2, confidence=0.97)


def at(day: int) -> datetime:
    return datetime(2026, 11, day, 9, 0, tzinfo=UTC)


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user. Patient 1 has
    discharge.pdf (fact 1, metformin 500 mg; fact 3, penicillin) and rx.pdf (fact 2,
    metformin 1000 mg); both metformin facts have their generic name, penicillin has
    none. Its conflicts, oldest first: 1, a C1 on facts 1 and 2, open; 2, a C2 on facts
    1 and 3, resolved by the clinician; 3, a C4 on fact 2, open. Patient 2 has fact 4
    and conflict 4, an open C4."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
             role=Role.nurse, password_hash="x"),
        User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
             role=Role.clinician, password_hash="x"),
        User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
             role=Role.admin, password_hash="x"),
        User(id=OTHER_CLINICIAN, email="jdoe@clinic.example", full_name="Jo Doe",
             role=Role.clinician, password_hash="x"),
    ])
    db.flush()
    db.add_all([PatientAssignment(user_id=NURSE, patient_id=1),
                PatientAssignment(user_id=CLINICIAN, patient_id=1),
                PatientAssignment(user_id=OTHER_CLINICIAN, patient_id=2)])
    for doc_id, patient_id, name in [(1, 1, "discharge.pdf"), (2, 1, "rx.pdf"),
                                     (3, 2, "rx.pdf")]:
        db.add(Document(id=doc_id, patient_id=patient_id, filename=name,
                        mime_type="application/pdf", storage_path=f"{patient_id}/{name}",
                        uploaded_by=NURSE))
        db.flush()
        db.add(ExtractionRunRow(id=doc_id, document_id=doc_id, model_name="m",
                                prompt_version="v1"))
    db.flush()
    for fact_id, doc_id, patient_id, extracted, generic in [
        (1, 1, 1, metformin(500), "metformin"), (2, 2, 1, metformin(1000), "metformin"),
        (3, 1, 1, PENICILLIN, None), (4, 3, 2, metformin(500), "metformin"),
    ]:
        db.add(FactRow.from_fact(Fact(id=fact_id, run_id=doc_id, document_id=doc_id,
                                      patient_id=patient_id, extracted=extracted,
                                      normalized_name=generic)))
    db.flush()
    db.add_all([
        Conflict(id=1, patient_id=1, rule=ConflictRule.c1, fact_a_id=1, fact_b_id=2,
                 reasons=[C1_REASON], created_at=at(20)),
        Conflict(id=2, patient_id=1, rule=ConflictRule.c2, fact_a_id=1, fact_b_id=3,
                 reasons=["Allergy to penicillin"], created_at=at(21),
                 status=ConflictStatus.resolved, note="Not the same drug.",
                 decided_by=CLINICIAN, decided_at=at(22)),
        Conflict(id=3, patient_id=1, rule=ConflictRule.c4, fact_a_id=2,
                 reasons=["Missing: route"], created_at=at(23)),
        Conflict(id=4, patient_id=2, rule=ConflictRule.c4, fact_a_id=4,
                 reasons=["Missing: route"], created_at=at(23)),
    ])
    db.commit()

    def make(user_id: int) -> TestClient:
        user = db.get_one(User, user_id)
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


def audit_actions(db: Session) -> list[tuple[AuditAction, int]]:
    return [(e.action, e.target_id)
            for e in db.scalars(select(AuditEntry).order_by(AuditEntry.id))]


def test_deciding_without_a_note_answers_422_and_changes_nothing(
    client_as: Callable[[int], TestClient], db: Session,
) -> None:
    # Each action's own wording, and blank notes, are checked in test_conflict_review.py.
    response = client_as(CLINICIAN).post("/conflicts/1/resolve", json={})

    assert response.status_code == 422
    assert "Write what you decided" in response.json()["detail"]
    assert db.get_one(Conflict, 1).status is ConflictStatus.open
    assert audit_actions(db) == []
