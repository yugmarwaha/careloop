"""Fact review: a clinician approves, corrects or rejects each extracted fact.

The decision is the fact's `status` (`facts.status`, which every query filters on).
`fact_reviews` holds who made the latest decision, when, and their note, for the
review screen ("Approved · P. Nair, 4:02 PM"). Each decision also adds an entry to
the audit log, which keeps every earlier decision.

`approve`, `correct`, `reject` and `reopen` are the only code that changes a fact's
review. Each saves the fact, its review row and its audit entry in one commit. Any
decision can replace an earlier one, so a clinician can fix a mistake:

- **Approve** accepts the model's values as extracted. Approving a corrected fact drops
  the correction; the audit entry keeps it.
- **Correct** stores the clinician's values beside the model's, which stay unedited. The
  kind cannot change, and the values pass `validation.check_values`.
- **Reject** keeps the fact out of the summary and the timeline.
- **Reopen** undoes a decision: the fact waits for review again, Pending, or Unverified
  when the model's values failed a check, with no correction and no review row. The audit
  entry (`fact.reopened`) keeps under `undone` the status, note, reviewer and
  correction it took back (decision `ymarwaha/024`).

Every decision also brings the patient's conflicts up to date, in the same commit
(`conflicts.detect_conflicts`): a correction or a rejection can add or remove one. A
changed name takes its generic name from the cache; when any of the patient's names
still has none, the review queues normalization after it commits
(`queue.enqueue_normalization`), so the request never waits for the model.

Repeating the current decision (approving an approved fact) is refused, so a double
click records one action. An Unverified fact can be reviewed like a Pending one: the
clinician sees why it is Unverified and decides. But approving one accepts values that
failed a check, so it takes one more, deliberate step: `acknowledge_unverified=True`,
the clinician's explicit "I checked this against the original". Without it the
approval is refused (422); with it, the audit entry records the acknowledgement and
the reasons. `needs_acknowledgement` is the one rule for which facts need it (decision
`ymarwaha/022`). Correcting or rejecting needs none: a correction's values pass
`check_values`, and a rejection accepts nothing.

The endpoints: `GET /patients/{patient_id}/facts` and `GET /facts/{fact_id}` for the
nurses and clinicians assigned to the patient, and `POST /facts/{fact_id}/approve`,
`/correct`, `/reject` and `/reopen` for those clinicians only. Each answers with the fact as the
review screen shows it: the model's values with the quote, the correction, the values in
use now, and the latest review.
"""

import logging
from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from redis.exceptions import RedisError
from sqlalchemy import DateTime, ForeignKey, Text, select
from sqlalchemy.orm import Mapped, Session, aliased, mapped_column

from app.audit import AuditAction, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.conflicts import detect_conflicts
from app.database import Base, DbSession
from app.facts import (
    ExtractedFact,
    Fact,
    FactCorrection,
    FactKind,
    FactStatus,
    FactValues,
    Unit,
    derived_columns,
)
from app.normalization import NORMALIZED_KINDS, cached_alias, waiting_for_names
from app.queue import enqueue_normalization
from app.tables import Document, FactRow
from app.users import Role, User
from app.validation import check_values

log = logging.getLogger(__name__)


class FactReview(Base):
    """The latest review of one fact. A new decision replaces the row."""

    __tablename__ = "fact_reviews"

    fact_id: Mapped[int] = mapped_column(ForeignKey(FactRow.id), primary_key=True)
    reviewed_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)  # shown as plain text, never HTML


class ReviewRefused(Exception):
    """A review that cannot be applied, of a fact or a conflict. `str(error)` is a
    plain-words message for the clinician. `conflict` is True when the record's current
    state is the reason (409), and False when the request itself is wrong (422)."""

    def __init__(self, message: str, *, conflict: bool) -> None:
        super().__init__(message)
        self.conflict = conflict


_ACTIONS = {
    FactStatus.approved: AuditAction.fact_approved,
    FactStatus.corrected: AuditAction.fact_corrected,
    FactStatus.rejected: AuditAction.fact_rejected,
    # A fact goes back to waiting only through `reopen`.
    FactStatus.pending: AuditAction.fact_reopened,
    FactStatus.unverified: AuditAction.fact_reopened,
}


def approve(
    db: Session,
    reviewer: User,
    row: FactRow,
    *,
    note: str | None = None,
    acknowledge_unverified: bool = False,
) -> Fact:
    """Accepts the model's values. A fact that `needs_acknowledgement` is refused unless
    `acknowledge_unverified` is True; the acknowledgement then goes in the audit entry."""
    fact = row.to_fact()
    _refuse_repeat(fact, FactStatus.approved)
    details: dict[str, Any] = {}
    if needs_acknowledgement(fact):
        if not acknowledge_unverified:
            raise ReviewRefused(
                "This fact is Unverified: " + _reasons(fact) + " Check it against the "
                "original document, then confirm that you checked it to approve it, "
                "or correct or reject it instead.",
                conflict=False,
            )
        details = {"acknowledged_unverified": True, "problems": list(fact.problems)}
    return _decide(db, reviewer, row, fact.model_copy(update={
        "status": FactStatus.approved, "correction": None,
    }), note, details=details)


def needs_acknowledgement(fact: Fact) -> bool:
    """Whether approving `fact` needs the clinician's explicit acknowledgement: the model's
    values failed a check (`facts.problems`), or the fact is Unverified. It holds after
    a correction or a rejection too, since approving goes back to the model's values.
    The model's confidence plays no part: it is the model's own guess, never a measure."""
    return fact.status is FactStatus.unverified or bool(fact.problems)


def _reasons(fact: Fact) -> str:
    if not fact.problems:
        return "a check failed."
    return " ".join(fact.problems)


def reject(db: Session, reviewer: User, row: FactRow, *, note: str | None = None) -> Fact:
    fact = row.to_fact()
    _refuse_repeat(fact, FactStatus.rejected)
    return _decide(db, reviewer, row, fact.model_copy(update={"status": FactStatus.rejected}),
                   note)


def correct(
    db: Session,
    reviewer: User,
    row: FactRow,
    values: FactValues,
    *,
    note: str | None = None,
    today: date | None = None,
) -> Fact:
    fact = row.to_fact()
    if values.kind != fact.extracted.kind:
        raise ReviewRefused(
            "A correction cannot change what kind of fact this is "
            f"({_words(fact.extracted.kind)} to {_words(values.kind)}). "
            "Reject the fact instead.",
            conflict=False,
        )
    if problems := check_values(values, today=today or date.today()):
        raise ReviewRefused(" ".join(problems), conflict=False)
    if values == current_values(fact):
        raise ReviewRefused(
            "The correction changes nothing. Approve the fact instead.", conflict=False
        )
    now = datetime.now(UTC)
    corrected = fact.model_copy(update={
        "status": FactStatus.corrected,
        "correction": FactCorrection(
            values=values, note=clean_note(note), corrected_by=reviewer.id, corrected_at=now
        ),
    })
    return _decide(db, reviewer, row, corrected, note, now=now)


def reopen(db: Session, reviewer: User, row: FactRow, *, note: str | None = None) -> Fact:
    """Undoes the fact's decision, whichever it was: the fact waits for review again,
    with the model's values. It goes back to Unverified when those values failed a check
    (`problems`, the same rule the reading used), else to Pending, so an undo never
    hides a failed check. Refused (409) for a fact that is already waiting."""
    fact = row.to_fact()
    if fact.status in WAITING_STATUSES:
        raise ReviewRefused("This fact is already waiting for review.", conflict=True)
    review = db.get(FactReview, row.id)
    undone: dict[str, Any] = {"status": fact.status.value}
    if review is not None:
        undone |= {"note": review.note, "reviewed_by": review.reviewed_by,
                   "reviewed_at": review.reviewed_at.isoformat()}
    if fact.correction is not None:
        undone["correction"] = fact.correction.values.model_dump(mode="json",
                                                                exclude_none=True)
    back = FactStatus.unverified if fact.problems else FactStatus.pending
    return _decide(db, reviewer, row, fact.model_copy(update={
        "status": back, "correction": None,
    }), note, details={"undone": undone})


# The statuses of facts a clinician has accepted. The summary and the timeline use
# these facts only; pending, unverified and rejected facts never reach either.
ACCEPTED_STATUSES = (FactStatus.approved, FactStatus.corrected)

# The statuses of facts still waiting for a clinician. The timeline counts them on
# their document, and the patient list on their patient, without showing them.
WAITING_STATUSES = (FactStatus.pending, FactStatus.unverified)


class AcceptedFact(BaseModel):
    """One accepted fact with the document it came from."""

    fact: Fact
    document_id: int
    document_filename: str
    document_date: date | None


def accepted_facts(db: Session, patient_id: int) -> list[AcceptedFact]:
    """The patient's approved and corrected facts, by document and extraction order."""
    rows = db.execute(
        select(FactRow, Document.filename, Document.document_date)
        .join(Document, Document.id == FactRow.document_id)
        .where(FactRow.patient_id == patient_id, FactRow.status.in_(ACCEPTED_STATUSES))
        .order_by(FactRow.document_id, FactRow.id)
    ).all()
    return [
        AcceptedFact(fact=row.to_fact(), document_id=row.document_id,
                     document_filename=name, document_date=day)
        for row, name, day in rows
    ]


def current_values(fact: Fact) -> FactValues:
    """What a fact says now, as plain `FactValues`. `Fact.current()` returns the model's
    `ExtractedFact` when there is no correction, which never equals a `FactValues`, so
    compare values through this."""
    return FactValues.model_validate(
        fact.current().model_dump(include=set(FactValues.model_fields))
    )


def _words(kind: FactKind) -> str:
    return kind.value.replace("_", " ")


def _refuse_repeat(fact: Fact, status: FactStatus) -> None:
    if fact.status is status:
        raise ReviewRefused(f"This fact is already {status.value}.", conflict=True)


def _derived(db: Session, before: FactValues, after: FactValues) -> dict[str, Any]:
    """The columns code fills from a fact's values, for its new current values, so
    none of them still describes the values a decision replaced. A changed name takes
    its generic name from the cache, or none until normalization answers; the conflict
    rules then compare it as written, never by the old name's generic name."""
    derived: dict[str, Any] = dict(derived_columns(after))
    if after.name != before.name:
        alias = cached_alias(db, after.name) if after.kind in NORMALIZED_KINDS else None
        derived["normalized_name"] = alias.generic_name if alias else None
        derived["drug_class"] = alias.drug_class.value if alias else None
    return derived


def clean_note(note: str | None) -> str | None:
    """A clinician's note as stored: stripped, and None when blank. Every review action
    (facts and conflicts) stores its note through this, so a blank note is never saved."""
    return (note or "").strip() or None


def _decide(
    db: Session,
    reviewer: User,
    row: FactRow,
    decided: Fact,
    note: str | None,
    *,
    now: datetime | None = None,
    details: dict[str, Any] | None = None,
) -> Fact:
    """Saves the decision, the review row, the audit entry and the patient's conflicts
    in one commit, then queues normalization if a name still has no generic name. The
    caller has locked the fact's row; `detect_conflicts` locks the patient after it.
    `details` adds the decision's own fields to the audit entry's. A fact that goes
    back to waiting (`reopen`) loses its review row: a waiting fact has no review."""
    now = now or datetime.now(UTC)
    note = clean_note(note)
    before = row.to_fact()
    old_values, new_values = current_values(before), current_values(decided)
    if new_values != old_values:
        decided = decided.model_copy(update=_derived(db, old_values, new_values))
    row.update_from(decided)

    review = db.get(FactReview, row.id)
    if decided.status in WAITING_STATUSES:
        if review is not None:
            db.delete(review)
    else:
        review = review or FactReview(fact_id=row.id)
        review.reviewed_by = reviewer.id
        review.reviewed_at = now
        review.note = note
        db.add(review)

    audit_details: dict[str, Any] = {"from": before.status.value, "note": note,
                                     **(details or {})}
    if new_values != old_values:
        audit_details["before"] = old_values.model_dump(mode="json", exclude_none=True)
        audit_details["after"] = new_values.model_dump(mode="json", exclude_none=True)
    record_audit(db, reviewer, _ACTIONS[decided.status], row.id,
                 patient_id=row.patient_id, details=audit_details)
    patient_id = row.patient_id
    detect_conflicts(db, patient_id)
    waiting = waiting_for_names(db, patient_id)
    db.commit()
    if waiting:
        _queue_normalization(patient_id)
    return row.to_fact()


def _queue_normalization(patient_id: int) -> None:
    # The review is saved either way. With Redis down, the names wait for the next
    # review or reading, and the conflicts screen counts them as not normalized.
    try:
        enqueue_normalization(patient_id)
    except RedisError:
        log.exception("Could not queue normalization for patient %s", patient_id)


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["facts"])

PatientStaff = Annotated[User, Depends(require_patient_access)]
Staff = Annotated[User, Depends(require_role(Role.nurse, Role.clinician))]
Clinician = Annotated[User, Depends(require_role(Role.clinician))]

NOTE_MAX = 1000  # the longest note any review action takes, fact or conflict


class ReviewOut(BaseModel):
    reviewed_by: int
    reviewer_name: str
    reviewed_at: datetime
    note: str | None  # the clinician's words; the frontend shows them as plain text


class FactOut(BaseModel):
    """One fact as the review screen shows it (mock-up 4)."""

    id: int
    patient_id: int
    document_id: int
    document_filename: str
    run_id: int
    status: FactStatus
    problems: list[str]  # why it is Unverified, in plain words; [] when it passed
    needs_acknowledgement: bool  # approving needs acknowledge_unverified (see approve)
    extracted: ExtractedFact  # The model's values, quote, page and confidence, unedited
    correction: FactCorrection | None
    current: FactValues  # the values in use: the correction if any, else the model's
    times_per_day: float | None
    dose_unit: Unit | None
    value_unit: Unit | None
    normalized_name: str | None
    drug_class: str | None
    review: ReviewOut | None  # None while the fact waits for a clinician


class ReviewIn(BaseModel):
    note: str | None = Field(default=None, max_length=NOTE_MAX)


class ApprovalIn(ReviewIn):
    # True when the clinician confirmed that they checked an Unverified fact against
    # the original. Approving one without it gets 422; for any other fact it is ignored.
    acknowledge_unverified: bool = False


class CorrectionIn(ReviewIn):
    values: FactValues  # every field, not only the changed ones


def facts_out(db: Session, *where: Any) -> list[FactOut]:
    """The facts matching `where`, by document and then in extraction order, each with
    its document's name and its latest review, in one query. It checks no access: the
    caller has already checked the facts' patient. Any screen that shows a fact uses
    this, so a fact has one shape everywhere."""
    reviewer = aliased(User)
    rows = db.execute(
        select(FactRow, Document.filename, FactReview, reviewer.full_name)
        .join(Document, Document.id == FactRow.document_id)
        .outerjoin(FactReview, FactReview.fact_id == FactRow.id)
        .outerjoin(reviewer, reviewer.id == FactReview.reviewed_by)
        .where(*where)
        .order_by(FactRow.document_id, FactRow.id)
    ).all()
    out = []
    for row, filename, review, reviewer_name in rows:
        fact = row.to_fact()
        out.append(FactOut(
            **fact.model_dump(exclude={"id"}),
            id=fact.stored_id,
            document_filename=filename,
            current=current_values(fact),
            needs_acknowledgement=needs_acknowledgement(fact),
            review=None if review is None else ReviewOut(
                reviewed_by=review.reviewed_by,
                reviewer_name=reviewer_name,
                reviewed_at=review.reviewed_at,
                note=review.note,
            ),
        ))
    return out


def _visible_fact(db: Session, user: User, fact_id: int, *, for_update: bool = False) -> FactRow:
    """The fact, if `user` may see its patient; otherwise 404, the same as an unknown id.
    `for_update` locks the row until the commit, so two clinicians reviewing the same
    fact at once are applied one after the other. The lock is FOR NO KEY UPDATE, which
    still lets a reading insert a conflict that points at this fact; FOR UPDATE would
    block that insert and deadlock with it (`conflicts.detect_conflicts`, Lock order)."""
    row = db.get(FactRow, fact_id, with_for_update={"key_share": True} if for_update else None)
    if row is not None:
        try:
            check_patient_access(db, user, row.patient_id)
        except HTTPException:
            row = None
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fact not found.")
    return row


def _fact_out(db: Session, fact_id: int) -> FactOut:
    return facts_out(db, FactRow.id == fact_id)[0]


@router.get("/patients/{patient_id}/facts")
def list_facts(
    patient_id: int,
    _: PatientStaff,
    db: DbSession,
    status_: Annotated[list[FactStatus] | None, Query(alias="status")] = None,
    document_id: int | None = None,
) -> list[FactOut]:
    """The patient's facts. `?status=pending&status=unverified` keeps only those
    statuses; `?document_id=` keeps one document's."""
    where: list[Any] = [FactRow.patient_id == patient_id]
    if status_:
        where.append(FactRow.status.in_(status_))
    if document_id is not None:
        where.append(FactRow.document_id == document_id)
    return facts_out(db, *where)


@router.get("/facts/{fact_id}")
def get_fact(fact_id: int, user: Staff, db: DbSession) -> FactOut:
    return _fact_out(db, _visible_fact(db, user, fact_id).id)


def _apply(
    db: Session, user: User, fact_id: int, decide: Callable[[FactRow], Fact]
) -> FactOut:
    """Runs one review decision and answers with the fact, or with the reason it was
    refused: 409 when the fact's state is the reason, 422 when the request is."""
    row = _visible_fact(db, user, fact_id, for_update=True)
    try:
        decide(row)
    except ReviewRefused as refused:
        db.rollback()
        code = status.HTTP_409_CONFLICT if refused.conflict else status.HTTP_422_UNPROCESSABLE_CONTENT
        raise HTTPException(code, str(refused)) from None
    return _fact_out(db, fact_id)


@router.post("/facts/{fact_id}/approve")
def approve_fact(fact_id: int, body: ApprovalIn, user: Clinician, db: DbSession) -> FactOut:
    return _apply(db, user, fact_id, lambda row: approve(
        db, user, row, note=body.note, acknowledge_unverified=body.acknowledge_unverified,
    ))


@router.post("/facts/{fact_id}/correct")
def correct_fact(fact_id: int, body: CorrectionIn, user: Clinician, db: DbSession) -> FactOut:
    return _apply(
        db, user, fact_id, lambda row: correct(db, user, row, body.values, note=body.note)
    )


@router.post("/facts/{fact_id}/reject")
def reject_fact(fact_id: int, body: ReviewIn, user: Clinician, db: DbSession) -> FactOut:
    return _apply(db, user, fact_id, lambda row: reject(db, user, row, note=body.note))


@router.post("/facts/{fact_id}/reopen")
def reopen_fact(fact_id: int, body: ReviewIn, user: Clinician, db: DbSession) -> FactOut:
    """Undo: the fact waits for review again (see `reopen`). The screen's Undo sends it
    after any decision."""
    return _apply(db, user, fact_id, lambda row: reopen(db, user, row, note=body.note))
