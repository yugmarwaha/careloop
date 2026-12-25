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


def test_record_audit_stores_who_did_what_to_what(db: Session, clinician: User) -> None:
    details = {"before": {"dose": 20}, "after": {"dose": 40}, "note": "confirmed with patient"}
    record_audit(db, clinician, AuditAction.fact_corrected, 7, patient_id=1, details=details)
    db.commit()

    entry = db.scalars(select(AuditEntry)).one()
    assert (entry.actor_id, entry.action, entry.target_type, entry.target_id) == (
        clinician.id, AuditAction.fact_corrected, "fact", 7,
    )
    assert entry.patient_id == 1
    assert entry.details == details
    assert entry.created_at is not None


def test_record_audit_leaves_the_commit_to_the_caller(db: Session, clinician: User) -> None:
    # The entry and the action it records are saved together or not at all.
    record_audit(db, clinician, AuditAction.fact_rejected, 7, patient_id=1)
    db.rollback()

    assert db.scalars(select(AuditEntry)).all() == []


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
