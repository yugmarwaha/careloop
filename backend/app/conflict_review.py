"""Conflict review: a clinician resolves, dismisses or reopens each conflict found.

A conflict is open until a clinician decides it. Every action needs a note, because
each one is a clinical judgment someone may have to explain later:
- **Resolve** says what the clinician decided. CareLoop never picks which document is
  right; the clinician does.
- **Dismiss** says why the conflict is not a real problem, such as a wrong drug match.
  Dismissing a real C2 (an allergy and a medication) without a word would leave no
  trace of why (`docs/decisions/ymarwaha/021-dismiss-note-and-reopen.md`).
- **Reopen** puts a resolved or dismissed conflict back to open, saying why. The row
  then holds no decision, as any open one; the earlier decisions stay in the audit
  log, and each conflict's `history` shows them.

`resolve`, `dismiss` and `reopen` are the only code that changes a conflict's status.
Each saves the change and an audit entry in one commit. A decision on a conflict that
is not open, and a reopening of one that is, are refused, so a double click records
one action and nothing is overwritten. No action changes a fact, so the rules are not
run again; to change a value, the clinician corrects the fact (`fact_review.correct`),
which runs them. `conflicts.detect_conflicts` never touches a decided conflict, and
treats a reopened one like any open one: kept with fresh reasons if the rules still
find it, deleted if its cause is gone.

The refusals, the note rules and the shape of each fact are shared with fact review
(`ReviewRefused`, `clean_note`, `NOTE_MAX`, `facts_out`), so the two screens behave
alike (`docs/decisions/dgupta57/023-conflict-review-module.md`).

The endpoints: `GET /patients/{patient_id}/conflicts` for the nurses and clinicians
assigned to the patient, and `POST /conflicts/{conflict_id}/resolve`, `/dismiss` and
`/reopen` for those clinicians only. Each conflict comes with its one or two facts in the fact review
screen's shape, and the list with how many of the patient's drug names still wait for
a generic name, since the rules may miss a conflict until they have one.
"""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import case, select
from sqlalchemy.orm import Session, aliased

from app.audit import AuditAction, AuditEntry, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.database import DbSession
from app.fact_review import FactOut, ReviewIn, ReviewRefused, clean_note, facts_out
from app.normalization import count_waiting_names
from app.tables import FactRow
from app.users import Role, User

_ACTIONS = {
    ConflictStatus.resolved: AuditAction.conflict_resolved,
    ConflictStatus.dismissed: AuditAction.conflict_dismissed,
    ConflictStatus.open: AuditAction.conflict_reopened,
}

# What each action's note must say, in plain words, when it is missing or blank.
_NOTE_NEEDED = {
    ConflictStatus.resolved: "Write what you decided in the note. CareLoop does not "
                             "pick which document is right.",
    ConflictStatus.dismissed: "Write in the note why this is not a real conflict.",
    ConflictStatus.open: "Write in the note why you are reopening this conflict.",
}


def resolve(db: Session, clinician: User, conflict: Conflict, note: str | None) -> Conflict:
    """Resolves an open conflict with the clinician's note, and commits."""
    _refuse_decided(conflict)
    return _change(db, clinician, conflict, ConflictStatus.resolved, note)


def dismiss(db: Session, clinician: User, conflict: Conflict, note: str | None) -> Conflict:
    """Dismisses an open conflict as not a real problem, with the clinician's note
    saying why, and commits."""
    _refuse_decided(conflict)
    return _change(db, clinician, conflict, ConflictStatus.dismissed, note)


def reopen(db: Session, clinician: User, conflict: Conflict, note: str | None) -> Conflict:
    """Puts a resolved or dismissed conflict back to open, with the clinician's note
    saying why, and commits. The audit entry keeps the decision it undoes."""
    if conflict.status is ConflictStatus.open:
        # `conflict=` picks HTTP 409 over 422, as on `AdminRefused`; not a clinical conflict.
        raise ReviewRefused("This conflict is already open.", conflict=True)
    return _change(db, clinician, conflict, ConflictStatus.open, note)


def _refuse_decided(conflict: Conflict) -> None:
    if conflict.status is not ConflictStatus.open:
        # `conflict=` picks HTTP 409 over 422, as on `AdminRefused`; not a clinical conflict.
        raise ReviewRefused(f"This conflict is already {conflict.status.value}.",
                            conflict=True)


def _change(
    db: Session, clinician: User, conflict: Conflict, to: ConflictStatus, note: str | None,
) -> Conflict:
    """Saves the new status and its audit entry in one commit, or refuses a blank note
    (422) and changes nothing. The caller has locked the conflict's row, so two
    clinicians acting at once are applied one after the other and the second is
    refused. The audit entry keeps the reasons the clinician saw, because an open
    conflict's reasons change when its facts are corrected. A reopening also keeps the
    decision it undoes, since the row forgets it: an open conflict has no decision."""
    cleaned = clean_note(note)
    if cleaned is None:
        raise ReviewRefused(_NOTE_NEEDED[to], conflict=False)
    fact_ids = [i for i in (conflict.fact_a_id, conflict.fact_b_id) if i is not None]
    details: dict[str, Any] = {"rule": conflict.rule.value, "fact_ids": fact_ids,
                               "reasons": list(conflict.reasons), "note": cleaned}
    if to is ConflictStatus.open:
        details["undone"] = {
            "status": conflict.status.value, "note": conflict.note,
            "decided_by": conflict.decided_by,
            "decided_at": None if conflict.decided_at is None
            else conflict.decided_at.isoformat(),
        }
        conflict.status, conflict.note = ConflictStatus.open, None
        conflict.decided_by = conflict.decided_at = None
    else:
        conflict.status, conflict.note = to, cleaned
        conflict.decided_by, conflict.decided_at = clinician.id, datetime.now(UTC)
    record_audit(db, clinician, _ACTIONS[to], conflict.id,
                 patient_id=conflict.patient_id, details=details)
    db.commit()
    return conflict


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["conflicts"])

PatientStaff = Annotated[User, Depends(require_patient_access)]
Clinician = Annotated[User, Depends(require_role(Role.clinician))]


class DecisionOut(BaseModel):
    decided_by: int
    decider_name: str
    decided_at: datetime
    note: str | None  # the clinician's words; the frontend shows them as plain text


class ConflictEventOut(BaseModel):
    """One action on a conflict, from the audit log: a decision or a reopening."""

    action: AuditAction
    actor_name: str
    at: datetime
    note: str | None  # the clinician's words; the frontend shows them as plain text


class ConflictOut(BaseModel):
    """One conflict as the conflicts screen shows it (mock-up 5)."""

    id: int
    patient_id: int
    rule: ConflictRule
    status: ConflictStatus
    reasons: list[str]
    facts: list[FactOut]  # fact_a, then fact_b if any: the sources side by side
    decision: DecisionOut | None  # None while the conflict is open
    # Every decision and reopening, oldest first; the last one is `decision` when the
    # conflict is decided. Empty for a conflict no clinician has acted on.
    history: list[ConflictEventOut]
    created_at: datetime


class ConflictsOut(BaseModel):
    conflicts: list[ConflictOut]
    # The patient's medication and allergy facts still without a generic name; the
    # rules compare those by the name as written, so a conflict may be missing.
    unnormalized_count: int


def _conflicts_out(db: Session, *where: Any) -> list[ConflictOut]:
    """The conflicts matching `where`, open ones first and then newest first, each with
    its facts, its decision and its history, in three queries whatever their number."""
    decider = aliased(User)
    rows = db.execute(
        select(Conflict, decider.full_name)
        .outerjoin(decider, decider.id == Conflict.decided_by)
        .where(*where)
        .order_by(case((Conflict.status == ConflictStatus.open, 0), else_=1),
                  Conflict.created_at.desc(), Conflict.id.desc())
    ).all()
    fact_ids = {i for row, _ in rows for i in (row.fact_a_id, row.fact_b_id) if i is not None}
    facts = {f.id: f for f in facts_out(db, FactRow.id.in_(fact_ids))} if fact_ids else {}
    history = _history(db, [row for row, _ in rows])
    return [
        ConflictOut(
            id=row.id, patient_id=row.patient_id, rule=row.rule, status=row.status,
            reasons=row.reasons, created_at=row.created_at,
            facts=[facts[i] for i in (row.fact_a_id, row.fact_b_id) if i is not None],
            decision=None if row.decided_at is None or row.decided_by is None else DecisionOut(
                decided_by=row.decided_by, decider_name=decider_name or "",
                decided_at=row.decided_at, note=row.note,
            ),
            history=history.get(row.id, []),
        )
        for row, decider_name in rows
    ]


def _history(db: Session, conflicts: list[Conflict]) -> dict[int, list[ConflictEventOut]]:
    """Each conflict's actions from the audit log, by conflict id, oldest first. The
    log is the one record of past decisions, so a reopening loses none of them."""
    if not conflicts:
        return {}
    rows = db.execute(
        select(AuditEntry, User.full_name)
        .join(User, User.id == AuditEntry.actor_id)
        .where(AuditEntry.target_type == AuditAction.conflict_resolved.target_type,
               AuditEntry.target_id.in_([c.id for c in conflicts]),
               AuditEntry.patient_id.in_({c.patient_id for c in conflicts}))
        .order_by(AuditEntry.id)
    ).all()
    history: dict[int, list[ConflictEventOut]] = {}
    for entry, actor_name in rows:
        history.setdefault(entry.target_id, []).append(ConflictEventOut(
            action=entry.action, actor_name=actor_name, at=entry.created_at,
            note=(entry.details or {}).get("note"),
        ))
    return history


def _visible_conflict(db: Session, user: User, conflict_id: int) -> Conflict:
    """The conflict, locked until the commit, if `user` may see its patient; otherwise
    404, the same as an unknown id. The lock makes two actions on one conflict take
    turns, so the second is refused, and makes `detect_conflicts` wait for a decision
    rather than delete the conflict under it. It is FOR NO KEY UPDATE like every lock
    on the review path (`conflicts.detect_conflicts`, Lock order)."""
    row = db.get(Conflict, conflict_id, with_for_update={"key_share": True})
    if row is not None:
        try:
            check_patient_access(db, user, row.patient_id)
        except HTTPException:
            row = None
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conflict not found.")
    return row


@router.get("/patients/{patient_id}/conflicts")
def list_conflicts(
    patient_id: int,
    _: PatientStaff,
    db: DbSession,
    status_: Annotated[list[ConflictStatus] | None, Query(alias="status")] = None,
) -> ConflictsOut:
    """The patient's conflicts. `?status=open` (repeatable) keeps only those statuses."""
    where: list[Any] = [Conflict.patient_id == patient_id]
    if status_:
        where.append(Conflict.status.in_(status_))
    return ConflictsOut(conflicts=_conflicts_out(db, *where),
                        unnormalized_count=count_waiting_names(db, patient_id))


def _apply(
    db: Session, user: User, conflict_id: int, decide: Callable[[Conflict], Conflict]
) -> ConflictOut:
    """Runs one action and answers with the conflict, or with the reason it was
    refused: 409 when the conflict's status is the reason, 422 when the request is."""
    row = _visible_conflict(db, user, conflict_id)
    try:
        decide(row)
    except ReviewRefused as refused:
        db.rollback()
        code = (status.HTTP_409_CONFLICT if refused.conflict
                else status.HTTP_422_UNPROCESSABLE_CONTENT)
        raise HTTPException(code, str(refused)) from None
    return _conflicts_out(db, Conflict.id == conflict_id)[0]


@router.post("/conflicts/{conflict_id}/resolve")
def resolve_conflict(
    conflict_id: int, body: ReviewIn, user: Clinician, db: DbSession
) -> ConflictOut:
    """Resolves an open conflict. The note, 1 to 1,000 characters, says what the
    clinician decided; a missing or blank one gets 422 with a plain-words reason."""
    return _apply(db, user, conflict_id, lambda row: resolve(db, user, row, body.note))


@router.post("/conflicts/{conflict_id}/dismiss")
def dismiss_conflict(
    conflict_id: int, body: ReviewIn, user: Clinician, db: DbSession
) -> ConflictOut:
    """Dismisses an open conflict as not a real problem. The note, 1 to 1,000
    characters, says why; a missing or blank one gets 422 with a plain-words reason."""
    return _apply(db, user, conflict_id, lambda row: dismiss(db, user, row, body.note))


@router.post("/conflicts/{conflict_id}/reopen")
def reopen_conflict(
    conflict_id: int, body: ReviewIn, user: Clinician, db: DbSession
) -> ConflictOut:
    """Puts a resolved or dismissed conflict back to open. The note, 1 to 1,000
    characters, says why; a missing or blank one gets 422, an open conflict 409."""
    return _apply(db, user, conflict_id, lambda row: reopen(db, user, row, body.note))
