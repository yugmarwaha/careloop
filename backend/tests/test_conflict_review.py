import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditEntry
from app.conflict_review import dismiss, reopen, resolve
from app.conflicts import Conflict, ConflictRule, ConflictStatus, detect_conflicts
from app.fact_review import ReviewRefused
from app.facts import ExtractedFact, Fact, FactKind
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import Role, User

NURSE, CLINICIAN = 1, 2
REASON = "Dose: 500 mg in discharge.pdf, 1000 mg in prescription.pdf"


def metformin(dose: float) -> ExtractedFact:
    return ExtractedFact(kind=FactKind.medication, name="metformin", dose=dose,
                         dose_unit_text="mg", frequency="BID",
                         quote=f"Metformin {dose:g} mg BID", page=1, confidence=0.9)


@pytest.fixture
def conflict(db: Session) -> Conflict:
    """An open C1 between facts 1 and 2 of patient 1. The facts sit in one document,
    so the rules do not find this conflict again: only a decision keeps it."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
             role=Role.nurse, password_hash="x"),
        User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
             role=Role.clinician, password_hash="x"),
    ])
    db.flush()
    db.add(Document(id=1, patient_id=1, filename="discharge.pdf", mime_type="application/pdf",
                    storage_path="1/a.pdf", uploaded_by=NURSE))
    db.flush()
    db.add(ExtractionRunRow(id=1, document_id=1, model_name="m", prompt_version="v1"))
    db.flush()
    db.add_all([FactRow.from_fact(Fact(id=n, run_id=1, document_id=1, patient_id=1,
                                       extracted=metformin(dose)))
                for n, dose in ((1, 500), (2, 1000))])
    db.flush()
    row = Conflict(id=1, patient_id=1, rule=ConflictRule.c1, fact_a_id=1, fact_b_id=2,
                   reasons=[REASON])
    db.add(row)
    db.commit()
    return row


@pytest.fixture
def clinician(db: Session, conflict: Conflict) -> User:
    return db.get_one(User, CLINICIAN)


def audit_entries(db: Session) -> list[AuditEntry]:
    return list(db.scalars(select(AuditEntry).order_by(AuditEntry.id)))


@pytest.mark.parametrize(("first", "second"), [
    (ConflictStatus.resolved, ConflictStatus.dismissed),
    (ConflictStatus.dismissed, ConflictStatus.resolved),
])
def test_a_decided_conflict_is_refused_and_recorded_once(
    db: Session, conflict: Conflict, clinician: User,
    first: ConflictStatus, second: ConflictStatus,
) -> None:
    decide = {ConflictStatus.resolved: resolve, ConflictStatus.dismissed: dismiss}
    decide[first](db, clinician, conflict, "first decision")

    with pytest.raises(ReviewRefused, match=f"already {first.value}") as refused:
        decide[second](db, clinician, conflict, "second decision")

    assert refused.value.conflict is True  # the conflict's state is the reason: 409
    db.rollback()
    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note) == (first, "first decision")
    assert len(audit_entries(db)) == 1


def test_the_rules_keep_a_reopened_conflict_they_find_again_and_refresh_its_reasons(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    # Move fact 2 to a second document, so the rules find the C1 again.
    db.add(Document(id=2, patient_id=1, filename="prescription.pdf",
                    mime_type="application/pdf", storage_path="1/b.pdf", uploaded_by=NURSE))
    db.flush()
    db.add(ExtractionRunRow(id=2, document_id=2, model_name="m", prompt_version="v1"))
    db.flush()
    db.get_one(FactRow, 2).document_id = db.get_one(FactRow, 2).run_id = 2
    conflict.reasons = ["an old reason"]
    db.commit()
    dismiss(db, clinician, conflict, "Same drug.")
    detect_conflicts(db, 1)  # decided: left exactly as it is
    db.commit()
    assert db.get_one(Conflict, 1).reasons == ["an old reason"]

    reopen(db, clinician, conflict, "The doses differ.")
    detect_conflicts(db, 1)
    db.commit()

    saved = db.get_one(Conflict, 1)
    assert saved.status is ConflictStatus.open
    assert saved.reasons != ["an old reason"] and any("Dose" in r for r in saved.reasons)
    assert len(db.scalars(select(Conflict)).all()) == 1  # kept, not a second copy
