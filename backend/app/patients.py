"""Patients as nurses and clinicians see them: create one, list theirs, open one.

A nurse or clinician creates a patient and is assigned to it in the same commit, so
they can open it at once (`docs/decisions/dgupta57/014`). The commit also records
`patient.created` in the audit log. The MRN is stored uppercase and is unique; the
database's unique constraint is the only check, so two creates of one MRN at once
end the same way as two in a row, with `PatientRefused` and nothing saved.

`list_patients` and `get_patient` answer `PatientOut`, one shape for the patient list
(mock-up 2) and the workspace heading. Each carries the patient's age, worked out here
so every screen shows the same number; `waiting_count`, the patient's facts still
Pending or Unverified (`fact_review.WAITING_STATUSES`); `open_conflict_count`
(`conflicts.open_count`); `failed_document_count` and `reading_document_count`, its
documents that are Failed, and Queued or Reading (`documents.status_count`); and
`summary_status` (`summary.summary_status`). Each count and status is defined in its
own module, and only gathered here.

These functions do not check access: the endpoints do, through `app.auth`.

`router` holds the endpoints, for nurses and clinicians; an admin gets 403 on all
three and lists patients through `/admin/patients` instead:

- `POST /patients`: create, 201. A taken MRN gets 409; a blank MRN or name, an
  unknown sex or a birth date in the future gets 422.
- `GET /patients`: the user's assigned patients.
- `GET /patients/{patient_id}`: one patient, for the staff assigned to it; anyone
  else on staff gets 404, as for a patient that does not exist.
"""

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Row, Select, case, func, literal, select, union_all
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import concerns
from app.audit import AuditAction, record_audit
from app.auth import require_patient_access, require_role
from app.conflicts import Conflict, ConflictStatus, open_count
from app.database import DbSession
from app.documents import READING_STATUSES, status_count
from app.fact_review import WAITING_STATUSES
from app.summary import SummaryState, summary_status
from app.tables import Document, DocumentStatus, FactRow, Patient
from app.users import PatientAssignment, Role, User

# The values `patients.sex` holds, as in the synthetic data's labels.
Sex = Literal["female", "male", "other"]


class PatientRefused(Exception):
    """A patient that cannot be created. `str(error)` is a plain-words message that
    names no other patient."""


class WorkPreview(BaseModel):
    issue: str | None
    source: str


class PatientOut(BaseModel):
    """A patient as staff see them in the list and the workspace heading."""

    id: int
    mrn: str
    full_name: str
    date_of_birth: date | None
    age: int | None  # whole years today; None without a date of birth
    sex: str | None
    waiting_count: int  # facts still Pending or Unverified
    open_conflict_count: int  # conflicts no clinician has resolved or dismissed
    open_concern_count: int  # the patient's portal concerns staff have not answered
    failed_document_count: int  # documents whose reading failed, waiting for Retry
    reading_document_count: int  # documents still Queued or Reading
    summary_status: SummaryState
    latest_document_at: datetime | None = None
    work_previews: dict[str, WorkPreview] = Field(default_factory=dict)


def age_on(date_of_birth: date | None, today: date) -> int | None:
    """Whole years from `date_of_birth` to `today`. Someone born on 29 February turns
    a year older on 1 March in a year with no 29 February."""
    if date_of_birth is None:
        return None
    before_birthday = (today.month, today.day) < (date_of_birth.month, date_of_birth.day)
    return today.year - date_of_birth.year - before_birthday


def create_patient(
    db: Session,
    creator: User,
    *,
    mrn: str,
    full_name: str,
    date_of_birth: date | None = None,
    sex: Sex | None = None,
) -> Patient:
    """Saves the patient, the creator's assignment and the audit entry in one commit,
    or raises `PatientRefused` when the MRN is taken and saves none of them.

    The caller checks the creator's role and the values' shape. The session must have
    nothing else pending: a taken MRN rolls it back."""
    mrn = mrn.strip().upper()
    patient = Patient(mrn=mrn, full_name=full_name.strip(), date_of_birth=date_of_birth,
                      sex=sex)
    db.add(patient)
    try:
        # The unique constraint on `mrn` decides, not a lookup first: a lookup could
        # miss a create running at the same time, which would then fail here anyway.
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise PatientRefused(f"The MRN {mrn} is already in use.") from error
    db.add(PatientAssignment(user_id=creator.id, patient_id=patient.id))
    record_audit(db, creator, AuditAction.patient_created, patient.id, patient_id=patient.id)
    db.commit()
    return patient


def list_patients(db: Session, user: User, *, today: date | None = None) -> list[PatientOut]:
    """The patients `user` is assigned to, by name."""
    query = (
        _patients_query()
        .join(PatientAssignment, PatientAssignment.patient_id == Patient.id)
        .where(PatientAssignment.user_id == user.id)
        .order_by(Patient.full_name, Patient.id)
    )
    patients = [_out(db, row, today) for row in db.execute(query).all()]
    if patients:
        _work_previews(db, {patient.id: patient for patient in patients})
    return patients


def _work_previews(db: Session, patients: dict[int, PatientOut]) -> None:
    """One bounded list query. Return at most one short preview per patient and filter."""
    concern = concerns.Concern
    ids = list(patients)
    candidates = union_all(
        select(Conflict.patient_id.label("patient"), literal("conflicts").label("kind"),
               Conflict.reasons[0].as_string().label("issue"), FactRow.document_id.label("doc"),
               Conflict.created_at.label("stamp"), Conflict.id.label("item"))
        .join(FactRow, FactRow.id == Conflict.fact_a_id)
        .where(Conflict.patient_id.in_(ids), Conflict.status == ConflictStatus.open),
        select(FactRow.patient_id, literal("facts"), FactRow.extracted["name"].as_string(),
               FactRow.document_id, Document.created_at, FactRow.id)
        .join(Document, Document.id == FactRow.document_id)
        .where(FactRow.patient_id.in_(ids), FactRow.status.in_(WAITING_STATUSES)),
        select(concern.patient_id, literal("concerns"), concern.message, concern.document_id,
               concern.created_at, concern.id)
        .where(concern.patient_id.in_(ids), concern.status == concerns.ConcernStatus.open),
        select(Document.patient_id,
               case((Document.status == DocumentStatus.failed, "failed"), else_="reading"),
               Document.failure_reason, Document.id, Document.created_at, Document.id)
        .where(Document.patient_id.in_(ids),
               Document.status.in_((*READING_STATUSES, DocumentStatus.failed))),
    ).subquery()
    c = candidates.c
    rank = func.row_number().over(
        partition_by=(c.patient, c.kind), order_by=(c.stamp.desc(), c.item.desc())
    )
    rows = select(c.patient, c.kind, c.doc, c.issue, rank.label("position")).subquery().c
    previews = (
        select(rows.patient, rows.kind, func.substr(rows.issue, 1, 120), Document.filename)
        .join(Document, Document.id == rows.doc)
        .where(rows.position == 1, Document.patient_id == rows.patient)
    )
    for patient_id, kind, issue, filename in db.execute(previews):
        patients[patient_id].work_previews[kind] = WorkPreview(issue=issue, source=filename)


def get_patient(db: Session, patient_id: int, *, today: date | None = None) -> PatientOut | None:
    """One patient, or None if there is no such patient."""
    row = db.execute(_patients_query().where(Patient.id == patient_id)).one_or_none()
    return None if row is None else _out(db, row, today)


def _patients_query() -> Select[Patient, int, int, int, int, int, datetime | None]:
    # The counts are subqueries per patient row, so the rows are one query however
    # many patients there are.
    waiting = (
        select(func.count(FactRow.id))
        .where(FactRow.patient_id == Patient.id, FactRow.status.in_(WAITING_STATUSES))
        .correlate(Patient)
        .scalar_subquery()
    )
    return select(
        Patient,
        waiting,
        open_count(Patient.id),
        concerns.open_count(Patient.id),
        status_count(Patient.id, (DocumentStatus.failed,)),
        status_count(Patient.id, READING_STATUSES),
        select(func.max(Document.created_at))
        .where(Document.patient_id == Patient.id)
        .correlate(Patient)
        .scalar_subquery(),
    )


def _out(
    db: Session, row: Row[Patient, int, int, int, int, int, datetime | None], today: date | None
) -> PatientOut:
    (patient, waiting_count, open_conflict_count, open_concern_count, failed_count,
     reading_count, latest_document_at) = row
    return PatientOut(
        id=patient.id,
        mrn=patient.mrn,
        full_name=patient.full_name,
        date_of_birth=patient.date_of_birth,
        age=age_on(patient.date_of_birth, today or date.today()),
        sex=patient.sex,
        waiting_count=waiting_count,
        open_conflict_count=open_conflict_count,
        open_concern_count=open_concern_count,
        failed_document_count=failed_count,
        reading_document_count=reading_count,
        latest_document_at=latest_document_at,
        # A few queries per patient, after the rows: whether a summary is out of date
        # needs the patient's accepted facts (decision `dgupta57/026`).
        summary_status=summary_status(db, patient.id),
    )


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["patients"])

Staff = Annotated[User, Depends(require_role(Role.nurse, Role.clinician))]
PatientStaff = Annotated[User, Depends(require_patient_access)]


class NewPatient(BaseModel):
    # At least one character that is not a space; the column limits the length.
    mrn: str = Field(min_length=1, max_length=32, pattern=r"\S")
    full_name: str = Field(min_length=1, max_length=200, pattern=r"\S")
    date_of_birth: date | None = None
    sex: Sex | None = None

    @field_validator("date_of_birth")
    @classmethod
    def _not_in_the_future(cls, value: date | None) -> date | None:
        if value is not None and value > date.today():
            raise ValueError("The date of birth cannot be in the future.")
        return value


@router.post("/patients", status_code=status.HTTP_201_CREATED)
def add_patient(details: NewPatient, user: Staff, db: DbSession) -> PatientOut:
    try:
        patient = create_patient(db, user, **details.model_dump())
    except PatientRefused as refused:
        raise HTTPException(status.HTTP_409_CONFLICT, str(refused)) from refused
    return _found(get_patient(db, patient.id))


@router.get("/patients")
def my_patients(user: Staff, db: DbSession) -> list[PatientOut]:
    return list_patients(db, user)


@router.get("/patients/{patient_id}")
def one_patient(patient_id: int, _: PatientStaff, db: DbSession) -> PatientOut:
    return _found(get_patient(db, patient_id))


def _found(patient: PatientOut | None) -> PatientOut:
    # An assignment needs a patient, so after the access check this is only a guard.
    if patient is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found.")
    return patient
