"""Admin: who can sign in, and which patients each nurse and clinician can see.

The four changes an admin makes are the functions below, and they are the only code
that adds users, deactivates them, or grants and removes patient access. Each one
saves its change and an audit entry (`app/audit.py`) in one commit, so neither is
saved without the other. A change that cannot be made raises `AdminRefused` and
saves nothing.

- `add_user`: a new, active user with an initial password chosen by the admin. Emails
  are unique in any letter case, including deactivated users' emails, because a
  deactivated user is kept, never deleted. A patient user (a portal account) names
  the patient whose record it reads, and each patient has at most one.
- `deactivate_user`: the user can no longer sign in, and their open sessions end at
  once. Their assignments stay, so the history of who had access stays readable;
  `auth.py` already turns away an inactive user. An admin cannot deactivate
  themself, so the last admin cannot lock everyone out.
- `assign` and `unassign`: access for one active nurse or clinician to one patient.
  Admins are never assigned: they never reach clinical content. Patient users are
  never assigned either: a portal account reaches its own record through `/portal`,
  never through the staff routes an assignment opens.

`router` holds the endpoints under `/admin`, for admins only: list and add users,
deactivate one, list patients by name and MRN, and list, grant and remove a patient's
staff. Their answers carry no clinical content. The admin screen's audit events come
from `GET /audit` in `app/audit.py`.
"""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.audit import AuditAction, record_audit
from app.auth import PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, require_role
from app.database import DbSession
from app.passwords import hash_password
from app.tables import Patient
from app.users import PatientAssignment, Role, User, UserSession


class AdminRefused(Exception):
    """A change the admin cannot make. `str(error)` is a plain-words message for the
    admin. `conflict` is True when the current state is the reason (409), and False
    when the request itself is wrong (422)."""

    def __init__(self, message: str, *, conflict: bool) -> None:
        super().__init__(message)
        self.conflict = conflict


def add_user(
    db: Session,
    admin: User,
    *,
    email: str,
    full_name: str,
    role: Role,
    password: str,
    patient_id: int | None = None,
) -> User:
    """`patient_id` is required for a patient user and refused for every other role,
    as the database's `ck_users_patient_role` also requires."""
    email = email.strip().lower()
    _check_portal_patient(db, role, patient_id)
    if db.scalar(select(User.id).where(func.lower(User.email) == email)) is not None:
        raise AdminRefused(f"A user with the email {email} already exists.", conflict=True)
    user = User(
        email=email,
        full_name=full_name.strip(),
        role=role,
        password_hash=hash_password(password),
        patient_id=patient_id,
    )
    db.add(user)
    db.flush()  # gives the user an id for the audit entry
    # Only in the details: `patient_id=` would put a sign-in account into the
    # patient's clinical history, which is for actions on the record.
    details = {"patient_id": patient_id} if patient_id is not None else None
    record_audit(
        db, admin, AuditAction.user_created, user.id, patient_id=None, details=details
    )
    db.commit()
    return user


def _check_portal_patient(db: Session, role: Role, patient_id: int | None) -> None:
    if role is not Role.patient:
        if patient_id is not None:
            raise AdminRefused(
                "Only a patient account is tied to a patient.", conflict=False
            )
        return
    if patient_id is None:
        raise AdminRefused(
            "Choose the patient this portal account is for.", conflict=False
        )
    if db.get(Patient, patient_id) is None:
        # Named in the body, not the path, so the request is what is wrong (422).
        raise AdminRefused(f"No patient has the id {patient_id}.", conflict=False)
    if db.scalar(select(User.id).where(User.patient_id == patient_id)) is not None:
        raise AdminRefused("This patient already has a portal account.", conflict=True)


def deactivate_user(db: Session, admin: User, user: User) -> None:
    if user.id == admin.id:
        raise AdminRefused("You cannot deactivate your own account.", conflict=False)
    if not user.is_active:
        raise AdminRefused(f"{user.full_name} is already deactivated.", conflict=True)
    user.is_active = False
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    record_audit(db, admin, AuditAction.user_deactivated, user.id, patient_id=None)
    db.commit()


def assign(db: Session, admin: User, user: User, patient: Patient) -> PatientAssignment:
    if user.role is Role.admin:
        raise AdminRefused(
            "Admins cannot be given access to patients.", conflict=False
        )
    if user.role is Role.patient:
        raise AdminRefused(
            "A patient's portal account cannot be given access to patients.",
            conflict=False,
        )
    if not user.is_active:
        raise AdminRefused(
            f"{user.full_name} is deactivated and cannot be given access.",
            conflict=False,
        )
    if db.get(PatientAssignment, (user.id, patient.id)) is not None:
        raise AdminRefused(
            f"{user.full_name} already has access to {patient.full_name}.", conflict=True
        )
    assignment = PatientAssignment(user_id=user.id, patient_id=patient.id)
    db.add(assignment)
    record_audit(db, admin, AuditAction.user_assigned, user.id, patient_id=patient.id)
    db.commit()
    return assignment


def unassign(db: Session, admin: User, user: User, patient: Patient) -> None:
    assignment = db.get(PatientAssignment, (user.id, patient.id))
    if assignment is None:
        raise AdminRefused(
            f"{user.full_name} has no access to {patient.full_name}.", conflict=True
        )
    db.delete(assignment)
    record_audit(db, admin, AuditAction.user_unassigned, user.id, patient_id=patient.id)
    db.commit()


# --- endpoints -------------------------------------------------------------------

# The admin check sits on the router, so a route added here later cannot forget it.
router = APIRouter(
    prefix="/admin", tags=["admin"], dependencies=[Depends(require_role(Role.admin))]
)

Admin = Annotated[User, Depends(require_role(Role.admin))]

# One "@" with text on both sides and a dot in the domain; no spaces. Enough to catch
# typing mistakes without a new dependency. Sign-in matches the stored text exactly.
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class NewUser(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    full_name: str = Field(min_length=1, max_length=200, pattern=r"\S")
    role: Role
    # At least 12 characters; the upper bound limits the hashing work per request.
    password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    patient_id: int | None = None  # required for role patient, refused for the rest


class AdminUserOut(BaseModel):
    """A user as the admin screen shows them: never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: Role
    is_active: bool
    created_at: datetime
    # A portal account's patient; None for staff and admins.
    patient_id: int | None
    patient_name: str | None = None


class AdminPatientOut(BaseModel):
    """Enough to pick a patient, to assign staff or make a portal account, and no
    clinical content. The birth date tells two patients of the same name apart, which
    matters most for a portal account, whose patient then reads the record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    mrn: str
    full_name: str
    date_of_birth: date | None


class NewAssignment(BaseModel):
    user_id: int


class AssignmentOut(BaseModel):
    user_id: int
    full_name: str
    role: Role
    is_active: bool
    since: datetime


def _refused(refused: AdminRefused) -> HTTPException:
    code = status.HTTP_409_CONFLICT if refused.conflict else status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(code, str(refused))


def _user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found.")
    return user


def _patient(db: Session, patient_id: int) -> Patient:
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found.")
    return patient


def _user_out(user: User, patient_name: str | None) -> AdminUserOut:
    return AdminUserOut.model_validate(user).model_copy(update={"patient_name": patient_name})


def _one_user_out(db: Session, user: User) -> AdminUserOut:
    patient = db.get(Patient, user.patient_id) if user.patient_id is not None else None
    return _user_out(user, patient.full_name if patient else None)


@router.get("/users")
def list_users(db: DbSession) -> list[AdminUserOut]:
    rows = db.execute(
        select(User, Patient.full_name)
        .outerjoin(Patient, Patient.id == User.patient_id)
        .order_by(User.full_name, User.id)
    )
    return [_user_out(user, patient_name) for user, patient_name in rows]


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(details: NewUser, admin: Admin, db: DbSession) -> AdminUserOut:
    try:
        user = add_user(db, admin, **details.model_dump())
    except AdminRefused as refused:
        raise _refused(refused) from None
    return _one_user_out(db, user)


@router.post("/users/{user_id}/deactivate")
def deactivate(user_id: int, admin: Admin, db: DbSession) -> AdminUserOut:
    user = _user(db, user_id)
    try:
        deactivate_user(db, admin, user)
    except AdminRefused as refused:
        raise _refused(refused) from None
    return _one_user_out(db, user)


@router.get("/patients")
def list_patients(db: DbSession) -> list[AdminPatientOut]:
    patients = db.scalars(select(Patient).order_by(Patient.full_name, Patient.id))
    return [AdminPatientOut.model_validate(patient) for patient in patients]


@router.get("/patients/{patient_id}/assignments")
def list_assignments(patient_id: int, db: DbSession) -> list[AssignmentOut]:
    _patient(db, patient_id)
    rows = db.execute(
        select(User, PatientAssignment.created_at)
        .join(PatientAssignment, PatientAssignment.user_id == User.id)
        .where(PatientAssignment.patient_id == patient_id)
        .order_by(User.full_name, User.id)
    )
    return [_assignment_out(user, since) for user, since in rows]


@router.post("/patients/{patient_id}/assignments", status_code=status.HTTP_201_CREATED)
def add_assignment(
    patient_id: int, details: NewAssignment, admin: Admin, db: DbSession
) -> AssignmentOut:
    patient = _patient(db, patient_id)
    user = db.get(User, details.user_id)
    if user is None:
        # The user is named in the body, not the path, so the request is what is wrong.
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"No user has the id {details.user_id}."
        )
    try:
        assignment = assign(db, admin, user, patient)
    except AdminRefused as refused:
        raise _refused(refused) from None
    return _assignment_out(user, assignment.created_at)


@router.delete(
    "/patients/{patient_id}/assignments/{user_id}", status_code=status.HTTP_204_NO_CONTENT
)
def remove_assignment(patient_id: int, user_id: int, admin: Admin, db: DbSession) -> None:
    patient = _patient(db, patient_id)
    user = _user(db, user_id)
    try:
        unassign(db, admin, user, patient)
    except AdminRefused as refused:
        raise _refused(refused) from None


def _assignment_out(user: User, since: datetime) -> AssignmentOut:
    return AssignmentOut(
        user_id=user.id,
        full_name=user.full_name,
        role=user.role,
        is_active=user.is_active,
        since=since,
    )
