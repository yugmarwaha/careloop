from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditEntry
from app.patients import (
    PatientRefused,
    create_patient,
    list_patients,
)
from app.tables import Document, DocumentStatus, Patient
from app.users import PatientAssignment, Role, User


@pytest.fixture
def nurse(db: Session) -> User:
    user = User(email="nokafor@clinic.example", full_name="Nkem Okafor", role=Role.nurse,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


@pytest.fixture
def clinician(db: Session) -> User:
    user = User(email="pnair@clinic.example", full_name="Priya Nair", role=Role.clinician,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


def count(db: Session, table: type) -> int:
    return db.scalar(select(func.count()).select_from(table)) or 0


def test_a_taken_mrn_in_any_case_is_refused_and_saves_nothing(
    db: Session, nurse: User, clinician: User
) -> None:
    first = create_patient(db, nurse, mrn="SYN-00412", full_name="Daniel Reyes")
    with pytest.raises(PatientRefused) as refused:
        create_patient(db, clinician, mrn=" syn-00412", full_name="Someone Else")
    # The message names the MRN only, never the patient who has it.
    assert str(refused.value) == "The MRN SYN-00412 is already in use."
    assert count(db, Patient) == 1
    assert count(db, PatientAssignment) == 1
    assert count(db, AuditEntry) == 1
    assert db.get(PatientAssignment, (clinician.id, first.id)) is None


def test_latest_document_at_is_patient_specific_and_nullable(db: Session, nurse: User) -> None:
    patient = create_patient(db, nurse, mrn="SYN-01", full_name="A Test")
    create_patient(db, nurse, mrn="SYN-02", full_name="B Test")
    for day in (4, 1):
        db.add(Document(
            patient_id=patient.id, filename="test.pdf", mime_type="application/pdf",
            storage_path=f"test-{day}", uploaded_by=nurse.id,
            created_at=datetime(2026, 1, day, tzinfo=UTC),
        ))
    db.commit()

    first, other = list_patients(db, nurse)
    assert first.latest_document_at is not None
    assert first.latest_document_at.day == 4
    assert other.latest_document_at is None


def test_worklist_bounds_issue_and_filename_to_newest_per_kind(db: Session, nurse: User) -> None:
    patient = create_patient(db, nurse, mrn="SYN-03", full_name="Test")
    for day in (4, 1):
        db.add(Document(
            patient_id=patient.id, filename=f"{day}.pdf", mime_type="application/pdf",
            storage_path=f"test-{day}", uploaded_by=nurse.id, status=DocumentStatus.failed,
            failure_reason=str(day) * 500, created_at=datetime(2026, 1, day, tzinfo=UTC),
        ))
    db.commit()
    [row] = list_patients(db, nurse)
    assert list(row.work_previews) == ["failed"]
    assert row.work_previews["failed"].source == "4.pdf"
    assert row.work_previews["failed"].issue == "4" * 120
