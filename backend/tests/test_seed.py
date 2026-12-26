import pytest
from sqlalchemy.orm import Session

from app import seed
from app.config import get_settings
from app.passwords import verify_password
from app.users import User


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
