"""Who can sign in, which patients each of them can see, and who is signed in now.

A nurse or clinician reaches a patient only through a row in `patient_assignments`;
an admin manages users and assignments and never reaches clinical content. A patient
user is a portal account: `patient_id` ties it to their own record, which it reads
only through `/portal` (`app/portal.py`). Users are deactivated, never deleted, so the
documents and corrections they made keep their author.
"""

from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, String, true
from sqlalchemy.orm import Mapped, mapped_column, validates

from app.database import Base, created_at_column, enum_column


class Role(StrEnum):
    nurse = "nurse"
    clinician = "clinician"
    admin = "admin"
    patient = "patient"  # a portal account, tied to one patient by `User.patient_id`



class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        # A patient user has exactly one patient, and no other user has one. The
        # database holds this, so no code path can make a portal account that reads
        # nobody's record, or a nurse that reads one without an assignment.
        CheckConstraint(
            "(role = 'patient') = (patient_id IS NOT NULL)", name="ck_users_patient_role"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # the sign-in name
    full_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[Role] = mapped_column(enum_column(Role))
    password_hash: Mapped[str] = mapped_column(String(255))  # never the password itself
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    created_at: Mapped[datetime] = created_at_column()
    # Only for a patient user: whose record the portal account reads. Unique, so a
    # patient has at most one account (caregiver access is out of scope, decision
    # raggarwal24/015). A string target for the same reason as on PatientAssignment.
    patient_id: Mapped[int | None] = mapped_column(
        ForeignKey("patients.id"), unique=True, default=None
    )

    @validates("email")
    def _lowercase(self, _key: str, email: str) -> str:
        # One spelling per address, so the unique constraint also stops "A@x" next to
        # "a@x", and sign-in can match on equality.
        return email.strip().lower()


class PatientAssignment(Base):
    """Staff member `user_id` may see patient `patient_id`. The key is the pair, so a
    second grant of the same access is refused rather than stored twice."""

    __tablename__ = "patient_assignments"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    # A string target, not `Patient.id`: app.tables imports this module for the
    # uploader's foreign key, so importing it back would be circular.
    patient_id: Mapped[int] = mapped_column(
        ForeignKey("patients.id"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = created_at_column()  # "Since" on the admin screen


class UserSession(Base):
    """One signed-in browser. The browser holds a random token in a cookie; the table
    holds only its SHA-256 hash, so someone who reads the table cannot sign in with
    it. Logging out deletes the row. `app/auth.py` is the only code that reads this."""

    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # hex SHA-256
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = created_at_column()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
