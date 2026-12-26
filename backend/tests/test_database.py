from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config

from app.config import get_settings
from app.database import get_engine

DATABASE_URL = "postgresql+psycopg://careloop@db.example:5432/careloop"
BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DATABASE_URL)
    get_settings.cache_clear()
    get_engine.cache_clear()


def test_migrations_run_against_configured_database(capsys: pytest.CaptureFixture[str]) -> None:
    config = Config(str(BACKEND / "alembic.ini"))

    command.upgrade(config, "head", sql=True)

    # Offline mode prints the SQL instead of connecting. It can only do that once
    # env.py has taken the PostgreSQL URL from the settings; an empty URL raises.
    assert capsys.readouterr().out.startswith("BEGIN;")
