import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditEntry
from app.patients import (
    PatientRefused,
    create_patient,
)
from app.tables import Patient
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
