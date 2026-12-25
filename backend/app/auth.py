"""Sign-in and access control: how a request proves who sent it, and what it may reach.

A sign-in starts a session. The browser keeps a random token in an HttpOnly cookie;
`user_sessions` keeps only the token's SHA-256 hash. Every request after that is
checked by one of the dependencies below, which every router uses instead of reading
cookies or roles itself:

- `CurrentUser`: anyone signed in, or 401.
- `require_role(Role.admin)`: only those roles, or 403.
- `require_patient_access`: for routes with `{patient_id}` in the path. A nurse or
  clinician needs an assignment to that patient; without one the answer is 404, the
  same as for a patient that does not exist, so ids cannot be probed. An admin gets
  403: admins never reach clinical content. A patient (a portal account) gets 403 as
  well, even for their own record: the staff routes show review notes and AI values,
  and a patient reads their record only through `/portal` (`app/portal.py`).
- `check_patient_access(db, user, patient_id)`: the same rule, for routes that find
  the patient through another record, such as `/documents/{document_id}`.

`change_password` lets any signed-in user, a patient included, replace their own
password; it ends their other sessions.

`router` holds the endpoints: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
and `POST /auth/password`. The frontend calls them through `/api`, which nginx and Vite strip.
"""

import hashlib
import secrets
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import DbSession
from app.passwords import hash_password, verify_password
from app.users import PatientAssignment, Role, User, UserSession

SESSION_COOKIE = "careloop_session"


def _token_hash(token: str) -> str:
    # SHA-256 is enough here, unlike for passwords: the token is 32 random bytes, so
    # there is nothing to guess and no need for a slow hash.
    return hashlib.sha256(token.encode()).hexdigest()


@lru_cache
def _unknown_user_hash() -> str:
    return hash_password("no user has this password")


def authenticate(db: Session, email: str, password: str) -> User | None:
    """The active user with this email and password, or None. Every failure looks
    the same to the caller, and an unknown email costs one hash check like a known
    one, so the answer time does not tell which emails exist."""
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        verify_password(_unknown_user_hash(), password)
        return None
    if not verify_password(user.password_hash, password) or not user.is_active:
        return None
    return user


def start_session(db: Session, user: User) -> str:
    """Stores a new session for `user` and returns the token for the cookie."""
    token = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(hours=get_settings().session_hours)
    db.add(UserSession(token_hash=_token_hash(token), user_id=user.id, expires_at=expires))
    db.commit()
    return token


def end_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == _token_hash(token)))
    db.commit()


# The bounds an admin's first password already has (`admin.NewUser`): at least 12
# characters, and at most 1,024 to bound the hashing work per request.
PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 1024


class PasswordRefused(Exception):
    """A password change that cannot be made. `str(error)` is a plain-words message
    for the user, and nothing was saved."""


def change_password(
    db: Session, user: User, current: str, new: str, keep_token_hash: str
) -> None:
    """Replaces `user`'s password with `new` once `current` is right, and ends every
    session of theirs except the one whose token hashes to `keep_token_hash`, the
    browser that asked. Someone who learned the old password and signed in elsewhere
    is signed out at once. Not audited, like signing in: the audit log records actions
    on the record and on other users' access, and a user changing their own password
    is neither."""
    if not verify_password(user.password_hash, current):
        raise PasswordRefused("Your current password is not right.")
    if len(new) < PASSWORD_MIN_LENGTH:
        raise PasswordRefused(
            f"Your new password needs at least {PASSWORD_MIN_LENGTH} characters."
        )
    if len(new) > PASSWORD_MAX_LENGTH:
        raise PasswordRefused(
            f"Your new password can have at most {PASSWORD_MAX_LENGTH:,} characters."
        )
    if new == current:
        raise PasswordRefused("Your new password is the same as your current one.")
    user.password_hash = hash_password(new)
    db.execute(
        delete(UserSession).where(
            UserSession.user_id == user.id, UserSession.token_hash != keep_token_hash
        )
    )
    db.commit()


def user_for_token(db: Session, token: str | None) -> User | None:
    """The user of a live session: the token is known, not expired, and its user is
    still active. Deactivating a user therefore ends their sessions at once."""
    if not token:
        return None
    return db.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == _token_hash(token),
            UserSession.expires_at > datetime.now(UTC),
            User.is_active,
        )
    )


def current_user(
    db: DbSession,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> User:
    user = user_for_token(db, token)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to continue.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(*roles: Role) -> Callable[[User], User]:
    """A dependency that lets only `roles` through: `Depends(require_role(Role.admin))`."""

    def check(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role cannot do this.")
        return user

    return check


def check_patient_access(db: Session, user: User, patient_id: int) -> None:
    """Raises 403 for an admin or a patient, and 404 for staff without an assignment
    to the patient. The role checks come first, so their 403 is the same for every id
    and tells nothing about which patients exist."""
    if user.role is Role.admin:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Admins cannot open patient records."
        )
    if user.role is Role.patient:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This page is for clinic staff.")
    assigned = db.get(PatientAssignment, (user.id, patient_id))
    if assigned is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found.")


def require_patient_access(patient_id: int, user: CurrentUser, db: DbSession) -> User:
    """For routes with `{patient_id}` in the path: the signed-in user, if they may
    see that patient."""
    check_patient_access(db, user, patient_id)
    return user


# --- endpoints -------------------------------------------------------------------

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)  # bounds the hashing work per request


class UserOut(BaseModel):
    """What the frontend learns about a user: enough to greet them and pick screens
    by role, never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: Role


def _set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_hours * 3600,
        httponly=True,  # page scripts cannot read it, so injected script cannot steal it
        samesite="strict",  # other sites cannot send requests that carry it
        secure=settings.session_cookie_secure,
        path="/",
    )


@router.post("/login")
def log_in(details: LoginRequest, response: Response, db: DbSession) -> UserOut:
    user = authenticate(db, details.email, details.password)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email or password is incorrect.")
    _set_session_cookie(response, start_session(db, user))
    return UserOut.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def log_out(
    response: Response,
    db: DbSession,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> None:
    """Ends this browser's session. Answers 204 even when signed out, so the button
    always works."""
    if token:
        end_session(db, token)
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, samesite="strict")


class PasswordChange(BaseModel):
    # Bounded here only to limit the work before `change_password` checks them; its
    # own checks give the messages the user reads.
    current_password: str = Field(max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(max_length=10 * PASSWORD_MAX_LENGTH)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_own_password(
    details: PasswordChange,
    user: CurrentUser,
    db: DbSession,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> None:
    """Changes the signed-in user's password and keeps this browser signed in. A
    refusal is 422 with the reason in plain words."""
    # `CurrentUser` already answered 401 without a token; "" would keep no session.
    keep = _token_hash(token) if token else ""
    try:
        change_password(db, user, details.current_password, details.new_password, keep)
    except PasswordRefused as refused:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(refused)) from None


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    """Who is signed in; the frontend calls it on load to restore the session."""
    return UserOut.model_validate(user)
