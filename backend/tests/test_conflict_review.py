from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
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


def test_resolve_saves_the_decision_who_when_and_an_audit_entry(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    before = datetime.now(UTC)

    resolve(db, clinician, conflict, "  Spoke to the GP: 1000 mg since October.  ")

    db.expire_all()  # read back what was committed
    saved = db.get_one(Conflict, 1)
    assert saved.status is ConflictStatus.resolved
    assert saved.note == "Spoke to the GP: 1000 mg since October."
    assert saved.decided_by == CLINICIAN
    assert saved.decided_at is not None
    assert saved.decided_at.replace(tzinfo=UTC) >= before  # SQLite drops the zone
    [entry] = audit_entries(db)
    assert (entry.actor_id, entry.action, entry.target_type, entry.target_id,
            entry.patient_id) == (CLINICIAN, AuditAction.conflict_resolved, "conflict", 1, 1)
    assert entry.details == {"rule": "C1", "fact_ids": [1, 2], "reasons": [REASON],
                             "note": "Spoke to the GP: 1000 mg since October."}


def test_dismiss_saves_the_note_who_when_and_an_audit_entry(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    dismiss(db, clinician, conflict, " Both are the same tablet, written twice. ")

    db.expire_all()
    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note, saved.decided_by) == (
        ConflictStatus.dismissed, "Both are the same tablet, written twice.", CLINICIAN)
    assert saved.decided_at is not None
    [entry] = audit_entries(db)
    assert entry.action is AuditAction.conflict_dismissed
    assert entry.details is not None
    assert entry.details["note"] == "Both are the same tablet, written twice."


@pytest.mark.parametrize(("decide", "words"), [
    (resolve, "Write what you decided"),
    (dismiss, "why this is not a real conflict"),
], ids=["resolve", "dismiss"])
def test_a_decision_without_a_note_is_refused_and_saves_nothing(
    db: Session, conflict: Conflict, clinician: User,
    decide: Callable[[Session, User, Conflict, str | None], Conflict], words: str,
) -> None:
    with pytest.raises(ReviewRefused, match=words) as refused:
        decide(db, clinician, conflict, "   ")

    assert refused.value.conflict is False  # the request is wrong: 422
    db.rollback()
    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note, saved.decided_by, saved.decided_at) == (
        ConflictStatus.open, None, None, None)
    assert audit_entries(db) == []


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


def test_a_decision_outlasts_the_rules_running_again(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    resolve(db, clinician, conflict, "Checked with the pharmacy.")

    detect_conflicts(db, 1)  # finds no C1 here, which would delete an open one
    db.commit()

    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note) == (ConflictStatus.resolved, "Checked with the pharmacy.")


def test_the_rules_would_have_deleted_it_while_open(db: Session, conflict: Conflict) -> None:
    # Guards the test above: without the decision, detection removes the conflict.
    detect_conflicts(db, 1)
    db.commit()

    assert db.get(Conflict, 1) is None


def test_a_single_fact_conflict_records_one_fact(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    c4 = Conflict(id=2, patient_id=1, rule=ConflictRule.c4, fact_a_id=1,
                  reasons=["Missing: route"])
    db.add(c4)
    db.commit()

    dismiss(db, clinician, c4, "The route is on the label.")

    [entry] = audit_entries(db)
    assert entry.details is not None and entry.details["fact_ids"] == [1]


# --- reopening ----------------------------------------------------------------------


@pytest.mark.parametrize("decide", [resolve, dismiss], ids=["resolved", "dismissed"])
def test_reopen_puts_a_decided_conflict_back_to_open_and_keeps_the_decision_in_the_log(
    db: Session, conflict: Conflict, clinician: User,
    decide: Callable[[Session, User, Conflict, str | None], Conflict],
) -> None:
    decide(db, clinician, conflict, "Same drug.")
    decided = db.get_one(Conflict, 1)
    decided_status, decided_at = decided.status, decided.decided_at
    assert decided_at is not None

    reopen(db, clinician, conflict, "  The pharmacy says the doses differ.  ")

    db.expire_all()
    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note, saved.decided_by, saved.decided_at) == (
        ConflictStatus.open, None, None, None)
    first, entry = audit_entries(db)
    assert first.action is _ACTION[decided_status]
    assert (entry.actor_id, entry.action, entry.target_id, entry.patient_id) == (
        CLINICIAN, AuditAction.conflict_reopened, 1, 1)
    assert entry.details == {
        "rule": "C1", "fact_ids": [1, 2], "reasons": [REASON],
        "note": "The pharmacy says the doses differ.",
        "undone": {"status": decided_status.value, "note": "Same drug.",
                   "decided_by": CLINICIAN, "decided_at": decided_at.isoformat()},
    }


_ACTION = {ConflictStatus.resolved: AuditAction.conflict_resolved,
           ConflictStatus.dismissed: AuditAction.conflict_dismissed}


def test_reopen_without_a_note_is_refused_and_keeps_the_decision(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    dismiss(db, clinician, conflict, "Same drug.")

    with pytest.raises(ReviewRefused, match="why you are reopening") as refused:
        reopen(db, clinician, conflict, "   ")

    assert refused.value.conflict is False  # 422
    db.rollback()
    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note) == (ConflictStatus.dismissed, "Same drug.")
    assert len(audit_entries(db)) == 1


def test_reopening_an_open_conflict_is_refused(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    with pytest.raises(ReviewRefused, match="already open") as refused:
        reopen(db, clinician, conflict, "Look again.")

    assert refused.value.conflict is True  # the conflict's state is the reason: 409
    db.rollback()
    assert db.get_one(Conflict, 1).status is ConflictStatus.open
    assert audit_entries(db) == []


def test_a_reopened_conflict_can_be_decided_again(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    dismiss(db, clinician, conflict, "Same drug.")
    reopen(db, clinician, conflict, "The doses differ after all.")

    resolve(db, clinician, conflict, "Confirmed 1000 mg with the GP.")

    saved = db.get_one(Conflict, 1)
    assert (saved.status, saved.note) == (ConflictStatus.resolved,
                                          "Confirmed 1000 mg with the GP.")
    assert [e.action for e in audit_entries(db)] == [
        AuditAction.conflict_dismissed, AuditAction.conflict_reopened,
        AuditAction.conflict_resolved]


def test_the_rules_delete_a_reopened_conflict_whose_cause_is_gone(
    db: Session, conflict: Conflict, clinician: User
) -> None:
    # The fixture's facts share one document, so the rules no longer find this C1. A
    # reopened conflict is open like any other, so detection removes it; the audit log
    # still holds its decision and the reopening.
    dismiss(db, clinician, conflict, "Same drug.")
    reopen(db, clinician, conflict, "Look again.")

    detect_conflicts(db, 1)
    db.commit()

    assert db.get(Conflict, 1) is None
    assert [e.action for e in audit_entries(db)] == [
        AuditAction.conflict_dismissed, AuditAction.conflict_reopened]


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
