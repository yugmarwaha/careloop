import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.admin import add_user
from app.audit import AuditAction, AuditEntry
from app.passwords import verify_password
from app.users import Role, User

PASSWORD = "correct horse battery"


@pytest.fixture
def admin(db: Session) -> User:
    user = User(email="admin@clinic.example", full_name="Ada Admin", role=Role.admin,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


def entries(db: Session) -> list[tuple[AuditAction, int, int | None, int]]:
    """Every audit entry as (action, target_id, patient_id, actor_id), oldest first."""
    rows = db.scalars(select(AuditEntry).order_by(AuditEntry.id))
    return [(e.action, e.target_id, e.patient_id, e.actor_id) for e in rows]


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
