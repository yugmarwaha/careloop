import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app import seed
from app.config import get_settings
from app.passwords import verify_password
from app.users import Role, User

# Portal accounts belong to a patient, so the seed, which makes no patients, has none.
STAFF_AND_ADMIN = sorted(role for role in Role if role is not Role.patient)


def test_seed_adds_one_user_for_each_staff_role_and_an_admin(db: Session) -> None:
    seed.seed_users(db, "seed-password")

    users = db.query(User).all()
    assert sorted(u.role for u in users) == STAFF_AND_ADMIN
    assert all(u.is_active for u in users)
    assert all(u.email.endswith("@clinic.example") for u in users)  # synthetic domain


def test_seeded_users_sign_in_with_the_given_password(db: Session) -> None:
    seed.seed_users(db, "seed-password")

    for user in db.query(User):
        assert verify_password(user.password_hash, "seed-password")


def test_seeding_twice_adds_nobody_and_keeps_passwords(db: Session) -> None:
    seed.seed_users(db, "first")
    seed.seed_users(db, "second")

    users = db.query(User).all()
    assert len(users) == len(STAFF_AND_ADMIN)
    assert all(verify_password(u.password_hash, "first") for u in users)


def test_seed_refuses_to_run_without_a_password(monkeypatch: pytest.MonkeyPatch) -> None:
    # Empty rather than unset: the environment wins over a developer's .env file.
    monkeypatch.setenv("SEED_PASSWORD", "")
    get_settings.cache_clear()

    with pytest.raises(SystemExit, match="SEED_PASSWORD"):
        seed.main()


def test_the_command_seeds_the_configured_database_and_says_who(
    db: Session, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("SEED_PASSWORD", "seed-password")
    get_settings.cache_clear()
    monkeypatch.setattr(seed, "get_engine", db.get_bind)  # the app's engine, here SQLite

    seed.main()
    seed.main()  # again, as after a redeploy

    first, second = capsys.readouterr().out.splitlines()
    assert first == ("Added 3 seed users: nokafor@clinic.example, pnair@clinic.example, "
                     "admin@clinic.example.")
    assert second == "Added 0 seed users: none were missing."
    assert all(verify_password(u.password_hash, "seed-password") for u in db.query(User))


@pytest.mark.parametrize("module", ["app.seed", "app.worker", "app.main"])
def test_each_entry_point_loads_every_table_its_tables_point_at(module: str) -> None:
    """`python -m app.seed` runs in a process of its own, where only what it imports is
    loaded; these tests' conftest imports every table, so only a fresh interpreter shows
    a foreign key whose table was never loaded (users.patient_id to patients)."""
    check = (f"import {module}; from app.database import Base; "
             "[fk.column for table in Base.metadata.tables.values() for fk in table.foreign_keys]")
    result = subprocess.run(
        [sys.executable, "-c", check], cwd=Path(__file__).resolve().parents[1], check=False,
        capture_output=True, text=True, env={"DATABASE_URL": "postgresql+psycopg://x@db.invalid/x"})
    assert result.returncode == 0, result.stderr[-500:]
