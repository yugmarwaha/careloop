
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.admin import (
    add_user,
    deactivate_user,
)
from app.audit import AuditAction, AuditEntry
from app.auth import start_session, user_for_token
from app.passwords import verify_password
from app.tables import Patient
from app.users import PatientAssignment, Role, User, UserSession

PASSWORD = "correct horse battery"


@pytest.fixture
def admin(db: Session) -> User:
    user = User(email="admin@clinic.example", full_name="Ada Admin", role=Role.admin,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


@pytest.fixture
def nurse(db: Session) -> User:
    user = User(email="nokafor@clinic.example", full_name="Nkem Okafor", role=Role.nurse,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


@pytest.fixture
def patient(db: Session) -> Patient:
    row = Patient(mrn="SYN-00412", full_name="Daniel Reyes")
    db.add(row)
    db.commit()
    return row


def entries(db: Session) -> list[tuple[AuditAction, int, int | None, int]]:
    """Every audit entry as (action, target_id, patient_id, actor_id), oldest first."""
    rows = db.scalars(select(AuditEntry).order_by(AuditEntry.id))
    return [(e.action, e.target_id, e.patient_id, e.actor_id) for e in rows]


# --- add a user -------------------------------------------------------------------


def test_add_user_stores_a_hash_and_records_who_added_them(
    db: Session, admin: User
) -> None:
    user = add_user(db, admin, email=" PNair@Clinic.Example ", full_name="Priya Nair",
                    role=Role.clinician, password=PASSWORD)

    stored = db.get(User, user.id)
    assert stored is not None
    assert stored.email == "pnair@clinic.example"
    assert stored.role is Role.clinician
    assert stored.is_active
    assert stored.password_hash != PASSWORD
    assert verify_password(stored.password_hash, PASSWORD)
    assert entries(db) == [(AuditAction.user_created, user.id, None, admin.id)]


# --- deactivate a user ------------------------------------------------------------


def test_deactivate_ends_every_session_and_keeps_the_user(
    db: Session, admin: User, nurse: User, patient: Patient
) -> None:
    db.add(PatientAssignment(user_id=nurse.id, patient_id=patient.id))
    tokens = [start_session(db, nurse), start_session(db, nurse)]

    deactivate_user(db, admin, nurse)

    assert db.get(User, nurse.id) is not None
    assert not nurse.is_active
    assert all(user_for_token(db, token) is None for token in tokens)
    assert db.scalars(select(UserSession)).all() == []
    # The assignment stays, so the history of who had access stays readable.
    assert db.get(PatientAssignment, (nurse.id, patient.id)) is not None
    assert entries(db) == [(AuditAction.user_deactivated, nurse.id, None, admin.id)]


# --- assign and unassign ----------------------------------------------------------


