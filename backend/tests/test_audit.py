import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry, AuditLogIsAppendOnly, record_audit
from app.tables import Patient
from app.users import Role, User


@pytest.fixture
def clinician(db: Session) -> User:
    user = User(email="pnair@clinic.example", full_name="Priya Nair",
                role=Role.clinician, password_hash="x")
    db.add_all([user, Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes")])
    db.commit()
    return user


def test_entries_cannot_be_changed_or_deleted(db: Session, clinician: User) -> None:
    entry = record_audit(db, clinician, AuditAction.fact_approved, 7, patient_id=1)
    db.commit()

    entry.target_id = 8
    with pytest.raises(AuditLogIsAppendOnly):
        db.commit()
    db.rollback()

    db.delete(entry)
    with pytest.raises(AuditLogIsAppendOnly):
        db.commit()
    db.rollback()

    assert db.scalars(select(AuditEntry.target_id)).all() == [7]
