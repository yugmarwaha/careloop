"""Concerns: a patient tells the clinic that something in their record looks wrong, and
staff answer once (decision raggarwal24/015).

A concern is about one fact or one document the patient can see in the portal. It is
plain text from the patient, at most 1,000 characters, and it changes nothing: if it is
right, a clinician corrects or rejects the fact through the normal review, or staff hide
the document. Its text is never sent to the model, so no module that calls the model
imports this one (`test_concerns.py` checks it).

- `raise_concern`: the portal's "Something looks wrong". The item must be the patient's
  and visible to them; one open concern per item; at most `CONCERNS_PER_DAY` in any
  24 hours, counted from this table.
- `answer_concern`: a nurse or clinician answers an open concern, once.
- `open_count(patient_id)`: open concerns per patient, as a correlated subquery, for
  the patient list.
- `concerns_out(db, *where)`: concerns with what they are about and who answered, the
  one shape staff and the portal both show.

Each change saves its audit entry in the same commit. `router` holds the staff
endpoints, `GET /patients/{patient_id}/concerns` and `POST /concerns/{concern_id}/answer`;
the portal's are in `app/portal.py`.
"""

from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    ScalarSelect,
    SQLColumnExpression,
    String,
    case,
    func,
    select,
)
from sqlalchemy.orm import Mapped, Session, aliased, mapped_column

from app.audit import AuditAction, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.database import Base, DbSession, created_at_column, enum_column
from app.documents import visible_documents
from app.fact_review import current_values
from app.facts import FactStatus
from app.tables import Document, DocumentType, FactRow, Patient
from app.users import Role, User

TEXT_MAX_LENGTH = 1000  # a message or an answer
CONCERNS_PER_DAY = 20  # per patient, in any 24 hours


class ConcernStatus(StrEnum):
    open = "open"  # waiting for the clinic
    answered = "answered"


class Concern(Base):
    __tablename__ = "concerns"
    __table_args__ = (
        # The document is the concern's patient's, as a fact's is (see FactRow).
        ForeignKeyConstraint(["document_id", "patient_id"],
                             ["documents.id", "documents.patient_id"]),
        # Answered means an answer, who and when; open means none of them.
        CheckConstraint(
            "(status = 'answered' AND answer IS NOT NULL AND answered_by IS NOT NULL "
            "AND answered_at IS NOT NULL) OR (status = 'open' AND answer IS NULL "
            "AND answered_by IS NULL AND answered_at IS NULL)",
            name="ck_concerns_answered",
        ),
        # The two reads: a patient's open concerns, for staff and the patient list.
        Index("ix_concerns_patient_id_status", "patient_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey(Patient.id))
    # Always set: a concern on a fact keeps the fact's document too.
    document_id: Mapped[int] = mapped_column(Integer)
    # Null for a concern about the whole document. SET NULL, so the concern outlives
    # its fact if a document is ever read again.
    fact_id: Mapped[int | None] = mapped_column(ForeignKey(FactRow.id, ondelete="SET NULL"))
    message: Mapped[str] = mapped_column(String(TEXT_MAX_LENGTH))  # plain text, never HTML
    raised_by: Mapped[int] = mapped_column(ForeignKey(User.id))  # the patient's account
    created_at: Mapped[datetime] = created_at_column()
    status: Mapped[ConcernStatus] = mapped_column(
        enum_column(ConcernStatus), default=ConcernStatus.open
    )
    answer: Mapped[str | None] = mapped_column(String(TEXT_MAX_LENGTH))
    answered_by: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ConcernRefused(Exception):
    """A concern or an answer that cannot be saved. `str(error)` is the plain-words
    message and `status_code` the HTTP answer. Nothing was saved."""

    def __init__(self, message: str, status_code: int) -> None:
        super().__init__(message)
        self.status_code = status_code


def _clean(text: str, blank: str) -> str:
    text = text.strip()
    if not text:
        raise ConcernRefused(blank, status.HTTP_422_UNPROCESSABLE_CONTENT)
    if len(text) > TEXT_MAX_LENGTH:
        raise ConcernRefused(f"Write at most {TEXT_MAX_LENGTH:,} characters.",
                             status.HTTP_422_UNPROCESSABLE_CONTENT)
    return text


def _not_found() -> ConcernRefused:
    return ConcernRefused("We could not find that in your records.",
                          status.HTTP_404_NOT_FOUND)


def _item_document(
    db: Session, patient_id: int, fact_id: int | None, document_id: int | None
) -> int:
    """The visible document the concern is about, from the fact when there is one.
    Another patient's item, a rejected fact and a hidden document are all not found."""
    if (fact_id is None) == (document_id is None):
        raise ConcernRefused("Choose one item or one document.",
                             status.HTTP_422_UNPROCESSABLE_CONTENT)
    shown = visible_documents(patient_id).subquery()
    if fact_id is not None:
        found = db.scalar(
            select(FactRow.document_id)
            .join(shown, shown.c.id == FactRow.document_id)
            .where(FactRow.id == fact_id, FactRow.patient_id == patient_id,
                   FactRow.status != FactStatus.rejected)
        )
    else:
        found = db.scalar(select(shown.c.id).where(shown.c.id == document_id))
    if found is None:
        raise _not_found()
    return found


def raise_concern(
    db: Session,
    user: User,
    *,
    fact_id: int | None = None,
    document_id: int | None = None,
    message: str,
) -> Concern:
    """Saves the patient's concern about one fact or one document, and its
    `concern.raised` entry, in one commit. `user` is a patient's portal account."""
    patient_id = user.patient_id
    if patient_id is None:
        raise _not_found()
    message = _clean(message, "Write what looks wrong.")
    document_id = _item_document(db, patient_id, fact_id, document_id)

    same_item = (Concern.fact_id == fact_id if fact_id is not None
                 else (Concern.document_id == document_id) & Concern.fact_id.is_(None))
    # Checked, not a unique index: two at once can both pass, and a duplicate concern
    # costs staff one more answer. An index would also break the SET NULL above.
    if db.scalar(select(Concern.id).where(same_item, Concern.status == ConcernStatus.open)):
        raise ConcernRefused(
            "You already told the clinic about this. Their answer will show in Messages.",
            status.HTTP_409_CONFLICT)
    since = datetime.now(UTC) - timedelta(hours=24)
    recent = db.scalar(select(func.count(Concern.id)).where(
        Concern.patient_id == patient_id, Concern.created_at >= since))
    if (recent or 0) >= CONCERNS_PER_DAY:
        raise ConcernRefused(
            f"You have sent {CONCERNS_PER_DAY} messages in the last 24 hours, the most "
            "allowed. Try again tomorrow, or call your clinic.",
            status.HTTP_429_TOO_MANY_REQUESTS)

    concern = Concern(patient_id=patient_id, document_id=document_id, fact_id=fact_id,
                      message=message, raised_by=user.id)
    db.add(concern)
    db.flush()  # gives the concern an id for the audit entry
    # The message is in the row; the entry says only what the concern is about.
    record_audit(db, user, AuditAction.concern_raised, concern.id, patient_id=patient_id,
                 details={"fact_id": fact_id, "document_id": document_id})
    db.commit()
    return concern


def answer_concern(db: Session, user: User, concern: Concern, answer: str) -> None:
    """Answers an open concern, once, with `concern.answered`, in one commit. The caller
    has locked the row (`_visible_concern`), so a second answer at the same time waits
    and is then refused."""
    answer = _clean(answer, "Write an answer for the patient.")
    if concern.status is not ConcernStatus.open:
        raise ConcernRefused("This concern already has an answer.", status.HTTP_409_CONFLICT)
    concern.status = ConcernStatus.answered
    concern.answer = answer
    concern.answered_by = user.id
    concern.answered_at = datetime.now(UTC)
    record_audit(db, user, AuditAction.concern_answered, concern.id,
                 patient_id=concern.patient_id)
    db.commit()


def open_count(patient_id: SQLColumnExpression[int]) -> ScalarSelect[int]:
    """How many of a patient's concerns are open, as a subquery correlated to the query
    it is placed in: `select(Patient, open_count(Patient.id))`."""
    return (
        select(func.count(Concern.id))
        .where(Concern.patient_id == patient_id, Concern.status == ConcernStatus.open)
        .correlate_except(Concern)
        .scalar_subquery()
    )


class ConcernOut(BaseModel):
    """A concern as staff and the patient see it. Never the patient's email."""

    id: int
    fact_id: int | None  # None for a concern about the whole document
    document_id: int
    # What it is about: the fact's name as in use now, or None for the document.
    fact_name: str | None
    document_filename: str
    doc_type: DocumentType
    message: str
    created_at: datetime
    status: ConcernStatus
    answer: str | None
    answered_by_name: str | None
    answered_at: datetime | None


def concerns_out(db: Session, *where: Any, open_first: bool = False) -> list[ConcernOut]:
    """The concerns matching `where`, newest first (open ones first with `open_first`),
    in one query. It checks no access: the caller has."""
    answerer = aliased(User)
    order: list[Any] = [Concern.created_at.desc(), Concern.id.desc()]
    if open_first:
        order.insert(0, case((Concern.status == ConcernStatus.open, 0), else_=1))
    rows = db.execute(
        select(Concern, FactRow, Document.filename, Document.doc_type, answerer.full_name)
        .join(Document, Document.id == Concern.document_id)
        .outerjoin(FactRow, FactRow.id == Concern.fact_id)
        .outerjoin(answerer, answerer.id == Concern.answered_by)
        .where(*where)
        .order_by(*order)
    ).all()
    return [
        ConcernOut(
            id=concern.id,
            fact_id=concern.fact_id,
            document_id=concern.document_id,
            fact_name=current_values(fact.to_fact()).name if fact is not None else None,
            document_filename=filename,
            doc_type=doc_type,
            message=concern.message,
            created_at=concern.created_at,
            status=concern.status,
            answer=concern.answer,
            answered_by_name=answered_by,
            answered_at=concern.answered_at,
        )
        for concern, fact, filename, doc_type, answered_by in rows
    ]


# --- staff endpoints ---------------------------------------------------------------------

router = APIRouter(tags=["concerns"])

Staff = Annotated[User, Depends(require_role(Role.nurse, Role.clinician))]
PatientStaff = Annotated[User, Depends(require_patient_access)]


class AnswerIn(BaseModel):
    # Bounded to limit the request; `answer_concern` gives the message the user reads.
    answer: str = Field(max_length=10 * TEXT_MAX_LENGTH)


def _visible_concern(db: Session, user: User, concern_id: int) -> Concern:
    """The concern, locked until the commit, if `user` may see its patient; otherwise
    404, the same as an unknown id. FOR NO KEY UPDATE, like every lock on the review
    path (`conflicts.detect_conflicts`, Lock order)."""
    concern = db.get(Concern, concern_id, with_for_update={"key_share": True})
    if concern is not None:
        try:
            check_patient_access(db, user, concern.patient_id)
        except HTTPException:
            concern = None
    if concern is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Concern not found.")
    return concern


@router.get("/patients/{patient_id}/concerns")
def list_concerns(
    patient_id: int,
    _: PatientStaff,
    db: DbSession,
    status_: Annotated[list[ConcernStatus] | None, Query(alias="status")] = None,
) -> list[ConcernOut]:
    """The patient's concerns, open ones first and then newest, whatever the portal
    shows now. `?status=open` (repeatable) keeps only those statuses."""
    where: list[Any] = [Concern.patient_id == patient_id]
    if status_:
        where.append(Concern.status.in_(status_))
    return concerns_out(db, *where, open_first=True)


@router.post("/concerns/{concern_id}/answer")
def answer(concern_id: int, body: AnswerIn, user: Staff, db: DbSession) -> ConcernOut:
    """Answers an open concern. 409 when it already has an answer, 422 for a blank or
    too long one."""
    concern = _visible_concern(db, user, concern_id)
    try:
        answer_concern(db, user, concern, body.answer)
    except ConcernRefused as refused:
        db.rollback()
        raise HTTPException(refused.status_code, str(refused)) from None
    return concerns_out(db, Concern.id == concern_id)[0]
