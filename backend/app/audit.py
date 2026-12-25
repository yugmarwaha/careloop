"""The audit log: who did which review action, to what, and when.

Every review action calls `record_audit()` in the same transaction as the change it
records, so the action and its entry are saved together or not at all:

    fact.status = FactStatus.approved
    record_audit(db, user, AuditAction.fact_approved, fact.id, patient_id=fact.patient_id)
    db.commit()

Two endpoints read the log, newest first, a page at a time:

- `GET /patients/{patient_id}/audit`: one patient's full history, with the details
  of each change, for the nurses and clinicians assigned to that patient.
- `GET /audit`: the newest entries across all patients for the admin screen. It says
  who did which action for which patient, and leaves out the target and the details,
  which are clinical content an admin never sees. The one target it names is a user,
  for an admin's own `user.*` changes, since the admin screen lists users already.

Entries are never changed or deleted: the ORM refuses an update or a delete of an
`AuditEntry`, so a mistake is fixed by a new action with its own entry. Users are
deactivated, never deleted, so every entry keeps its actor.

An action's name says what it acts on (`fact.approved` acts on a fact), so callers
cannot record a mismatched target type. A new kind of action is one new
`AuditAction` value; the column stores the value as text, so it needs no migration.
"""

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import ForeignKey, Index, Integer, Row, String, event, select
from sqlalchemy.orm import Mapped, Mapper, Session, mapped_column

from app.auth import require_patient_access, require_role
from app.database import Base, DbSession, created_at_column, enum_column
from app.tables import JsonB, Patient
from app.users import Role, User


class AuditAction(StrEnum):
    """Each review action. The part before the dot is the kind of thing it acts on."""

    fact_approved = "fact.approved"
    fact_corrected = "fact.corrected"
    fact_rejected = "fact.rejected"
    # A clinician undid a fact's decision; `details["undone"]` keeps what it undid.
    fact_reopened = "fact.reopened"
    conflict_resolved = "conflict.resolved"
    conflict_dismissed = "conflict.dismissed"
    conflict_reopened = "conflict.reopened"
    summary_generated = "summary.generated"
    # A clinician asked for a patient overview, or approved one for the patient portal
    # with the `facts_hash` it was approved at (app/patient_overview.py). The target is
    # the overview's `summaries` row.
    patient_overview_generated = "patient_overview.generated"
    patient_overview_approved = "patient_overview.approved"
    # A nurse or clinician added a patient (app/patients.py); the target is the patient.
    patient_created = "patient.created"
    # A nurse or clinician took a document out of the patient's portal, with
    # `details["reason"]`, or put it back (app/documents.py). The target is the document.
    document_hidden_from_portal = "document.hidden_from_portal"
    document_shown_in_portal = "document.shown_in_portal"
    # A patient told the clinic something looks wrong (app/concerns.py), with the
    # fact and document ids in the details, and staff answered it. The target is the
    # concern; its message and answer stay in the `concerns` table.
    concern_raised = "concern.raised"
    concern_answered = "concern.answered"
    # An admin's changes to users and access (app/admin.py). The target is the user;
    # an assignment's entry also names the patient.
    user_created = "user.created"
    user_deactivated = "user.deactivated"
    user_assigned = "user.assigned"
    user_unassigned = "user.unassigned"

    @property
    def target_type(self) -> str:
        return self.value.split(".", 1)[0]


class AuditEntry(Base):
    __tablename__ = "audit_log"
    # The two reads: one patient's history, and the newest entries for the admin.
    __table_args__ = (Index("ix_audit_log_patient_id_id", "patient_id", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)  # also the order of entries
    created_at: Mapped[datetime] = created_at_column()
    actor_id: Mapped[int] = mapped_column(ForeignKey(User.id))
    action: Mapped[AuditAction] = mapped_column(enum_column(AuditAction))
    target_type: Mapped[str] = mapped_column(String(32))  # from `action`, for queries
    target_id: Mapped[int] = mapped_column(Integer)
    # Null only for an action on no patient, such as an admin's change to a user.
    patient_id: Mapped[int | None] = mapped_column(ForeignKey(Patient.id))
    # What changed, for actions that change a value: for example the values before
    # and after a correction, and the clinician's note. Clinical content, so only
    # staff assigned to the patient may read it.
    details: Mapped[dict[str, Any] | None] = mapped_column(JsonB)


class AuditLogIsAppendOnly(Exception):
    """Raised when code tries to change or delete an audit entry."""


@event.listens_for(AuditEntry, "before_update")
@event.listens_for(AuditEntry, "before_delete")
def _refuse_change(_mapper: Mapper[AuditEntry], _connection: Any, entry: AuditEntry) -> None:
    # Guards the ORM, the only way the app writes. A raw SQL UPDATE would get past it;
    # no code here issues one.
    raise AuditLogIsAppendOnly(f"Audit entry {entry.id} cannot be changed or deleted.")


def record_audit(
    db: Session,
    actor: User,
    action: AuditAction,
    target_id: int,
    *,
    patient_id: int | None,
    details: dict[str, Any] | None = None,
) -> AuditEntry:
    """Adds an audit entry to `db` without committing it. The caller commits it with
    the change it records, so neither is saved without the other."""
    entry = AuditEntry(
        actor_id=actor.id,
        action=action,
        target_type=action.target_type,
        target_id=target_id,
        patient_id=patient_id,
        details=details,
    )
    db.add(entry)
    return entry


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["audit"])

PatientStaff = Annotated[User, Depends(require_patient_access)]
Admin = Annotated[User, Depends(require_role(Role.admin))]

# A page of entries: at most `limit`, all older than `before_id` (the last id of the
# page before). Ids only grow, so a page never repeats or skips an entry.
Limit = Annotated[int, Query(ge=1, le=200)]
BeforeId = Annotated[int | None, Query(ge=1)]


class AuditEntryOut(BaseModel):
    """One entry of a patient's history, for the staff assigned to the patient."""

    id: int
    created_at: datetime
    actor_id: int
    actor_name: str
    action: AuditAction
    target_type: str
    target_id: int
    details: dict[str, Any] | None


class AdminAuditEntryOut(BaseModel):
    """One entry for the admin screen: who, what kind of action, which patient, when.
    No details, and no target except a user's name for a `user.*` action ("Gave Priya
    Nair access"), because any other target leads to clinical content."""

    id: int
    created_at: datetime
    actor_name: str
    action: AuditAction
    patient_id: int | None
    patient_name: str | None
    patient_mrn: str | None
    # The user a `user.*` action changed; None for every other action.
    user_name: str | None = None


def _page(
    db: Session, *where: Any, limit: int, before_id: int | None
) -> list[Row[AuditEntry, str, Patient | None]]:
    """Entries matching `where`, newest first, with the actor's name and the patient."""
    query = (
        select(AuditEntry, User.full_name, Patient)
        .join(User, User.id == AuditEntry.actor_id)
        .outerjoin(Patient, Patient.id == AuditEntry.patient_id)
        .where(*where)
        .order_by(AuditEntry.id.desc())
        .limit(limit)
    )
    if before_id is not None:
        query = query.where(AuditEntry.id < before_id)
    return list(db.execute(query).all())


@router.get("/patients/{patient_id}/audit")
def patient_audit(
    patient_id: int,
    _: PatientStaff,
    db: DbSession,
    limit: Limit = 50,
    before_id: BeforeId = None,
) -> list[AuditEntryOut]:
    rows = _page(db, AuditEntry.patient_id == patient_id, limit=limit, before_id=before_id)
    return [
        AuditEntryOut(
            id=entry.id,
            created_at=entry.created_at,
            actor_id=entry.actor_id,
            actor_name=actor_name,
            action=entry.action,
            target_type=entry.target_type,
            target_id=entry.target_id,
            details=entry.details,
        )
        for entry, actor_name, _patient in rows
    ]


@router.get("/audit")
def recent_audit(
    _: Admin, db: DbSession, limit: Limit = 50, before_id: BeforeId = None
) -> list[AdminAuditEntryOut]:
    rows = _page(db, limit=limit, before_id=before_id)
    # One query for the names of the users the page's `user.*` actions changed.
    user_ids = {entry.target_id for entry, _, _ in rows if entry.target_type == "user"}
    names: dict[int, str] = {}
    if user_ids:
        query = select(User.id, User.full_name).where(User.id.in_(user_ids))
        names = {row.id: row.full_name for row in db.execute(query)}
    return [
        AdminAuditEntryOut(
            id=entry.id,
            created_at=entry.created_at,
            actor_name=actor_name,
            action=entry.action,
            patient_id=entry.patient_id,
            patient_name=patient.full_name if patient else None,
            patient_mrn=patient.mrn if patient else None,
            user_name=names.get(entry.target_id) if entry.target_type == "user" else None,
        )
        for entry, actor_name, patient in rows
    ]
