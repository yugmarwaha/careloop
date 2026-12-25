"""Approving a patient overview, and which overview the portal shows
(`app/patient_overview.py`, decision raggarwal24/015)."""

from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.documents import set_portal_visibility
from app.fact_review import ReviewRefused
from app.patient_overview import approval_blockers, approve, portal_overview
from app.summary import (
    Audience,
    Summary,
    SummarySentence,
    SummaryStatus,
    facts_for,
    facts_hash,
    newest_document_id,
)
from app.tables import Document
from app.users import User
from tests.portal_data import (
    CANARY,
    CLINICIAN,
    DISCHARGE,
    METFORMIN,
    NURSE,
    PENICILLIN,
    REVIEWED,
    add_record,
)

CONFLICT_OPEN = "1 possible conflict is still open. Resolve it first."


@pytest.fixture
def record(db: Session, tmp_path: Path) -> Session:
    """Patient 1 of `tests.portal_data`, whose conflict 1 (metformin and aspirin) is
    open."""
    add_record(db, tmp_path)
    return db


def user(db: Session, user_id: int) -> User:
    found = db.get(User, user_id)
    assert found is not None
    return found


def overview(db: Session, status: SummaryStatus = SummaryStatus.ready, *,
             current: bool = True) -> Summary:
    """A patient overview of patient 1 with one kept sentence and one dropped one,
    built from the record as it is now, or from facts that have changed since."""
    attempt = Summary(
        patient_id=1, requested_by=CLINICIAN, audience=Audience.patient, status=status,
        last_document_id=newest_document_id(db, 1),
        facts_hash=facts_hash(facts_for(db, 1, Audience.patient)) if current else "stale",
    )
    db.add(attempt)
    db.flush()
    db.add_all([
        SummarySentence(summary_id=attempt.id, position=0,
                        text="Your records list metformin 500 mg.", fact_ids=[METFORMIN],
                        kept=True),
        SummarySentence(summary_id=attempt.id, position=1,
                        text=f"{CANARY} You should stop metformin.", fact_ids=[METFORMIN],
                        kept=False, drop_reason='It gives advice ("you should").'),
    ])
    db.commit()
    return attempt


def resolve_conflicts(db: Session) -> None:
    for conflict in db.scalars(select(Conflict).where(Conflict.status == ConflictStatus.open)):
        conflict.status = ConflictStatus.resolved
        conflict.note = "Checked with the patient."
        conflict.decided_by = CLINICIAN
        conflict.decided_at = REVIEWED
    db.commit()


def audit_actions(db: Session) -> list[str]:
    return list(db.scalars(select(AuditEntry.action).order_by(AuditEntry.id)))


# --- what blocks approval ---------------------------------------------------------------


@pytest.mark.parametrize(("status", "blocker"), [
    (SummaryStatus.generating, "The overview is still being written."),
    (SummaryStatus.failed, "The overview failed. Make a new one."),
])
def test_only_a_ready_overview_can_be_approved(
    record: Session, status: SummaryStatus, blocker: str
) -> None:
    assert approval_blockers(record, overview(record, status))[0] == blocker


def test_an_open_conflict_blocks_approval(record: Session) -> None:
    assert approval_blockers(record, overview(record)) == [CONFLICT_OPEN]


def test_blockers_list_why_it_is_out_of_date_before_the_conflicts(record: Session) -> None:
    record.add(Conflict(id=3, patient_id=1, rule=ConflictRule.c5, fact_a_id=METFORMIN,
                        fact_b_id=PENICILLIN, reasons=["a second one"],
                        prompt_version="contradictions-v1"))
    record.commit()

    assert approval_blockers(record, overview(record, current=False)) == [
        "Facts were reviewed, or a document hidden or shown, after this overview was made.",
        "2 possible conflicts are still open. Resolve them first.",
    ]


def test_a_current_ready_overview_with_no_open_conflict_has_no_blocker(
    record: Session,
) -> None:
    resolve_conflicts(record)
    assert approval_blockers(record, overview(record)) == []


# --- approving ----------------------------------------------------------------------


def test_approval_is_refused_with_the_first_blocker_and_saves_nothing(
    record: Session,
) -> None:
    attempt = overview(record)

    with pytest.raises(ReviewRefused) as refused:
        approve(record, user(record, CLINICIAN), attempt)

    assert str(refused.value) == CONFLICT_OPEN and refused.value.conflict
    record.refresh(attempt)
    assert (attempt.approved_by, attempt.approved_at) == (None, None)
    assert "patient_overview.approved" not in audit_actions(record)


def test_approving_saves_who_and_when_with_its_audit_entry(record: Session) -> None:
    resolve_conflicts(record)
    attempt = overview(record)

    approve(record, user(record, CLINICIAN), attempt)

    record.refresh(attempt)
    assert attempt.approved_by == CLINICIAN and attempt.approved_at is not None
    entry = record.scalars(select(AuditEntry).where(
        AuditEntry.action == AuditAction.patient_overview_approved)).one()
    assert (entry.actor_id, entry.target_type, entry.target_id, entry.patient_id) == (
        CLINICIAN, "patient_overview", attempt.id, 1)
    assert entry.details == {"facts_hash": attempt.facts_hash}


def test_approving_an_approved_current_overview_changes_nothing(record: Session) -> None:
    resolve_conflicts(record)
    attempt = overview(record)
    approve(record, user(record, CLINICIAN), attempt)
    approved_at = attempt.approved_at
    entries = audit_actions(record)

    approve(record, user(record, CLINICIAN), attempt)

    assert attempt.approved_at == approved_at
    assert audit_actions(record) == entries


def test_an_out_of_date_approved_overview_cannot_be_approved_again(record: Session) -> None:
    resolve_conflicts(record)
    attempt = overview(record)
    approve(record, user(record, CLINICIAN), attempt)
    record.add(Document(id=9, patient_id=1, filename="new.pdf", mime_type="application/pdf",
                        storage_path="x", uploaded_by=NURSE))
    record.commit()

    with pytest.raises(ReviewRefused, match="A document was added after this overview"):
        approve(record, user(record, CLINICIAN), attempt)


# --- what the portal shows ------------------------------------------------------------


def approved(db: Session) -> Summary:
    resolve_conflicts(db)
    attempt = overview(db)
    approve(db, user(db, CLINICIAN), attempt)
    return attempt


def test_the_portal_shows_no_overview_before_approval(record: Session) -> None:
    overview(record)
    resolve_conflicts(record)
    assert portal_overview(record, 1) is None


def test_the_portal_shows_the_approved_current_overview(record: Session) -> None:
    attempt = approved(record)
    overview(record)  # a newer one, not approved yet, does not hide it
    assert portal_overview(record, 1) is attempt


def test_hiding_a_document_takes_the_overview_out_of_the_portal(record: Session) -> None:
    approved(record)
    document = record.get(Document, DISCHARGE)
    assert document is not None

    set_portal_visibility(record, user(record, NURSE), document, True, "Not this patient.")

    assert portal_overview(record, 1) is None


def test_a_new_upload_takes_the_overview_out_of_the_portal(record: Session) -> None:
    approved(record)
    record.add(Document(id=9, patient_id=1, filename="new.pdf", mime_type="application/pdf",
                        storage_path="x", uploaded_by=NURSE))
    record.commit()
    assert portal_overview(record, 1) is None


def test_a_conflict_opened_after_approval_takes_it_out_of_the_portal(record: Session) -> None:
    approved(record)
    record.add(Conflict(id=3, patient_id=1, rule=ConflictRule.c5, fact_a_id=METFORMIN,
                        fact_b_id=PENICILLIN, reasons=["new"],
                        prompt_version="contradictions-v1"))
    record.commit()
    assert portal_overview(record, 1) is None


def test_another_patients_overview_is_never_theirs(record: Session) -> None:
    approved(record)
    assert portal_overview(record, 2) is None
