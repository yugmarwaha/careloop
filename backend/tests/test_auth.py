import hashlib
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.auth import (
    authenticate,
    start_session,
    user_for_token,
)
from app.passwords import hash_password
from app.tables import Patient
from app.users import PatientAssignment, Role, User, UserSession

PASSWORD = "seed-password"


@pytest.fixture
def people(db: Session) -> dict[str, User]:
    """A nurse assigned to patient 1 only, a clinician assigned to nobody, an admin,
    patient 1's own portal account, and patients 1 and 2. All sign in with PASSWORD."""
    stored = hash_password(PASSWORD)
    users = {
        role.value: User(
            email=f"{role.value}@clinic.example",
            full_name=role.value.title(),
            role=role,
            password_hash=stored,
            patient_id=1 if role is Role.patient else None,
        )
        for role in Role
    }
    db.add_all([Patient(id=1, mrn="SYN-1", full_name="Daniel Reyes"),
                Patient(id=2, mrn="SYN-2", full_name="Ana Lima")])
    db.flush()
    db.add_all(users.values())
    db.flush()
    db.add(PatientAssignment(user_id=users["nurse"].id, patient_id=1))
    db.commit()
    return users


# --- signing in ---------------------------------------------------------------


def test_authenticate_accepts_the_right_password_in_any_email_case(
    db: Session, people: dict[str, User]
) -> None:
    assert authenticate(db, " Nurse@Clinic.Example ", PASSWORD) == people["nurse"]


def test_authenticate_refuses_a_deactivated_user(
    db: Session, people: dict[str, User]
) -> None:
    people["nurse"].is_active = False
    db.commit()

    assert authenticate(db, "nurse@clinic.example", PASSWORD) is None


# --- sessions -----------------------------------------------------------------


def test_session_token_finds_its_user_and_only_its_hash_is_stored(
    db: Session, people: dict[str, User]
) -> None:
    token = start_session(db, people["nurse"])

    assert user_for_token(db, token) == people["nurse"]
    stored = db.query(UserSession).one()
    assert stored.token_hash == hashlib.sha256(token.encode()).hexdigest()
    assert token not in stored.token_hash


def test_expired_session_no_longer_finds_its_user(
    db: Session, people: dict[str, User]
) -> None:
    token = start_session(db, people["nurse"])
    db.query(UserSession).one().expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db.commit()

    assert user_for_token(db, token) is None


def test_deactivating_a_user_ends_their_access_at_once(
    db: Session, people: dict[str, User]
) -> None:
    token = start_session(db, people["nurse"])
    people["nurse"].is_active = False
    db.commit()

    assert user_for_token(db, token) is None


@pytest.mark.parametrize("token", ["", "made-up"])
def test_missing_or_unknown_token_finds_nobody(
    db: Session, people: dict[str, User], token: str | None
) -> None:
    assert user_for_token(db, token) is None
