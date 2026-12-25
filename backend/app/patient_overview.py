"""The patient overview's approval, and which overview the portal shows (decision
raggarwal24/015).

A patient overview is a `summaries` row with `audience = 'patient'`: the summary's
worker job writes it with its own task, and each kept sentence passed the citation
check and the plain-sentence check (`summary.write_summary`). A patient cannot judge
a sentence, so the portal shows an overview only once a clinician approved it, and
only while it is still current.

`approval_blockers` is the one list of what stands in the way, in plain words: the
overview is not Ready, it is out of date (`summary.out_of_date_reasons`), or a
possible conflict is open, since a patient told two doses cannot tell which to take.
`approve` refuses with the first blocker. `portal_overview` asks the same question
again on every read, so a later upload, review, hidden document or new conflict takes
the overview out of the portal at once, with nothing to remember to clear.

The endpoints, for the patient's assigned staff: `GET /patients/{patient_id}/patient-overview`
(nurses and clinicians), and `POST /patients/{patient_id}/patient-overviews` and
`POST /patients/{patient_id}/patient-overviews/{overview_id}/approval` (clinicians only:
approving says the overview is clinically right, as approving a fact does).
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditAction, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.conflicts import Conflict, ConflictStatus
from app.database import DbSession
from app.fact_review import ReviewRefused
from app.summary import (
    AttemptOut,
    Audience,
    Summary,
    SummaryOut,
    SummarySentence,
    SummaryStatus,
    attempt_out,
    newest_attempts,
    out_of_date_reasons,
    start_attempt,
    summary_out,
    user_name,
)
from app.users import Role, User


def approval_blockers(db: Session, overview: Summary) -> list[str]:
    """Why `overview` cannot be approved, or shown in the portal, now; [] when nothing
    stands in the way. In order: not Ready, each out-of-date reason, open conflicts."""
    if overview.status is SummaryStatus.generating:
        return ["The overview is still being written."]
    if overview.status is SummaryStatus.failed:
        return ["The overview failed. Make a new one."]
    blockers = out_of_date_reasons(db, overview)
    open_conflicts = db.scalar(
        select(func.count(Conflict.id)).where(Conflict.patient_id == overview.patient_id,
                                              Conflict.status == ConflictStatus.open)
    ) or 0
    if open_conflicts == 1:
        blockers.append("1 possible conflict is still open. Resolve it first.")
    elif open_conflicts:
        blockers.append(
            f"{open_conflicts} possible conflicts are still open. Resolve them first.")
    return blockers


def approve(db: Session, user: User, overview: Summary) -> None:
    """Records that `user` approved `overview` for the patient portal, with a
    `patient_overview.approved` audit entry holding the `facts_hash` it was approved
    at, in one commit. Raises `ReviewRefused` (409) with the first blocker.

    Approving one already approved and not out of date changes nothing, even while a
    conflict opened since keeps it out of the portal: the approval was given when no
    conflict was open, and `portal_overview` checks again on every read. The caller
    locks the row first, so two approvals at once save one."""
    if overview.approved_at is not None and overview.status is SummaryStatus.ready \
            and not out_of_date_reasons(db, overview):
        return
    if blockers := approval_blockers(db, overview):
        raise ReviewRefused(blockers[0], conflict=True)
    overview.approved_by = user.id
    overview.approved_at = datetime.now(UTC)
    record_audit(db, user, AuditAction.patient_overview_approved, overview.id,
                 patient_id=overview.patient_id,
                 details={"facts_hash": overview.facts_hash})
    db.commit()


def portal_overview(db: Session, patient_id: int) -> Summary | None:
    """The overview the patient sees: their newest approved one, while nothing blocks
    it now, else None. The only way the portal reads the summaries table."""
    newest = db.scalar(
        select(Summary)
        .where(Summary.patient_id == patient_id, Summary.audience == Audience.patient,
               Summary.status == SummaryStatus.ready, Summary.approved_at.is_not(None))
        .order_by(Summary.id.desc())
    )
    if newest is None or approval_blockers(db, newest):
        return None
    return newest


def kept_sentences(db: Session, overview: Summary) -> list[str]:
    """The overview's sentences the checks kept, in order: what the patient reads."""
    return list(db.scalars(
        select(SummarySentence.text)
        .where(SummarySentence.summary_id == overview.id, SummarySentence.kept)
        .order_by(SummarySentence.position)
    ))


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["patient overview"])

PatientStaff = Annotated[User, Depends(require_patient_access)]
Clinician = Annotated[User, Depends(require_role(Role.clinician))]


class OverviewOut(SummaryOut):
    """A Ready overview as staff see it: the sentences the patient would read, with
    their citations for staff, and where its approval stands."""

    approved_by_name: str | None
    approved_at: datetime | None
    approved: bool  # approved and nothing blocks it now: the patient sees it
    approval_blockers: list[str]


class PatientOverviewView(BaseModel):
    current: OverviewOut | None  # the latest Ready overview, None until there is one
    attempt: AttemptOut | None  # a newer one still Generating, or Failed and why


def _overview_out(db: Session, overview: Summary) -> OverviewOut:
    blockers = approval_blockers(db, overview)
    approved = overview.approved_at is not None
    return OverviewOut(
        **summary_out(db, overview).model_dump(),
        approved_by_name=user_name(db, overview.approved_by) if approved else None,
        approved_at=overview.approved_at,
        approved=approved and not blockers,
        approval_blockers=blockers,
    )


def _view(db: Session, patient_id: int) -> PatientOverviewView:
    latest, ready = newest_attempts(db, patient_id, Audience.patient)
    return PatientOverviewView(current=_overview_out(db, ready) if ready else None,
                               attempt=attempt_out(db, latest, ready))


@router.get("/patients/{patient_id}/patient-overview")
def get_patient_overview(patient_id: int, _: PatientStaff, db: DbSession) -> PatientOverviewView:
    return _view(db, patient_id)


@router.post("/patients/{patient_id}/patient-overviews",
             status_code=status.HTTP_202_ACCEPTED)
def make_patient_overview(patient_id: int, user: Clinician, db: DbSession) -> PatientOverviewView:
    """Asks the worker for a new overview, with the summary's refusals
    (`summary.start_attempt`) and a `patient_overview.generated` audit entry."""
    check_patient_access(db, user, patient_id)
    start_attempt(db, user, patient_id, Audience.patient)
    return _view(db, patient_id)


@router.post("/patients/{patient_id}/patient-overviews/{overview_id}/approval")
def approve_patient_overview(
    patient_id: int, overview_id: int, user: Clinician, db: DbSession
) -> PatientOverviewView:
    """Approves one of the patient's overviews for their portal. 404 for another
    patient's id or a clinician summary's, 409 with the first blocker."""
    check_patient_access(db, user, patient_id)
    overview = db.get(Summary, overview_id, with_for_update={"key_share": True})
    if overview is None or overview.patient_id != patient_id \
            or overview.audience is not Audience.patient:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such overview.")
    try:
        approve(db, user, overview)
    except ReviewRefused as refused:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(refused)) from None
    return _view(db, patient_id)
