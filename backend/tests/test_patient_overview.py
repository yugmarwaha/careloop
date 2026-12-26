"""Approving a patient overview, and which overview the portal shows
(`app/patient_overview.py`, decision raggarwal24/015)."""

from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.conflicts import Conflict, ConflictRule, ConflictStatus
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
    METFORMIN,
    NURSE,
    PENICILLIN,
    REVIEWED,
    add_record,
)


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


@pytest.mark.parametrize(("status", "blocker"), [
    (SummaryStatus.generating, "The overview is still being written."),
    (SummaryStatus.failed, "The overview failed. Make a new one."),
])
def test_only_a_ready_overview_can_be_approved(
    record: Session, status: SummaryStatus, blocker: str
) -> None:
    assert approval_blockers(record, overview(record, status))[0] == blocker


def test_blockers_list_why_it_is_out_of_date_before_the_conflicts(record: Session) -> None:
    record.add(Conflict(id=3, patient_id=1, rule=ConflictRule.c5, fact_a_id=METFORMIN,
                        fact_b_id=PENICILLIN, reasons=["a second one"],
                        prompt_version="contradictions-v1"))
    record.commit()

    assert approval_blockers(record, overview(record, current=False)) == [
        "Facts were reviewed, or a document hidden or shown, after this overview was made.",
        "2 possible conflicts are still open. Resolve them first.",
    ]


def test_an_out_of_date_approved_overview_cannot_be_approved_again(record: Session) -> None:
    resolve_conflicts(record)
    attempt = overview(record)
    approve(record, user(record, CLINICIAN), attempt)
    record.add(Document(id=9, patient_id=1, filename="new.pdf", mime_type="application/pdf",
                        storage_path="x", uploaded_by=NURSE))
    record.commit()

    with pytest.raises(ReviewRefused, match="A document was added after this overview"):
        approve(record, user(record, CLINICIAN), attempt)


def approved(db: Session) -> Summary:
    resolve_conflicts(db)
    attempt = overview(db)
    approve(db, user(db, CLINICIAN), attempt)
    return attempt


def test_another_patients_overview_is_never_theirs(record: Session) -> None:
    approved(record)
    assert portal_overview(record, 2) is None
