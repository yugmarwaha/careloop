"""Synthetic users for a new database: one nurse, one clinician and one admin, named
as in the mock-ups. Every address is at clinic.example, a domain reserved for
examples, so no real person's data is stored.

Run after the migrations: `python -m app.seed` with `SEED_PASSWORD` set. All three
users get that password. Running it again adds only missing users and never changes
an existing user's password.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

import app.tables  # noqa: F401  (loads `patients`, which users.patient_id points at)
from app.config import get_settings
from app.database import get_engine
from app.passwords import hash_password
from app.users import Role, User

SEED_USERS = [
    ("nokafor@clinic.example", "Nkem Okafor", Role.nurse),
    ("pnair@clinic.example", "Dr. Priya Nair", Role.clinician),
    ("admin@clinic.example", "Admin User", Role.admin),
]


def seed_users(session: Session, password: str) -> list[str]:
    """Adds each seed user that is not there yet; returns the emails it added."""
    existing = set(session.scalars(select(User.email)))
    added = [email for email, _, _ in SEED_USERS if email not in existing]
    session.add_all(
        User(email=email, full_name=name, role=role, password_hash=hash_password(password))
        for email, name, role in SEED_USERS
        if email in added
    )
    session.commit()
    return added


def main() -> None:
    password = get_settings().seed_password
    if not password:
        raise SystemExit("Set SEED_PASSWORD to the password the seed users should get.")
    with Session(get_engine()) as session:
        added = seed_users(session, password)
    print(f"Added {len(added)} seed users: {', '.join(added) or 'none were missing'}.")


if __name__ == "__main__":
    main()
