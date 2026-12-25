"""The evaluation's own database, `careloop_eval`: dropped, created and migrated at the
start of every run, so each run starts empty and the same as the last.

The interface contract:

- `eval_database_url()` reads `EVAL_DATABASE_URL`, with the password from
  `POSTGRES_PASSWORD` when the URL has none, and refuses, with `EvalDatabaseError`,
  any URL whose database is not exactly `careloop_eval`, or that has query parameters,
  which the driver would let override it. A run drops its database, so a URL pasted
  with the wrong name must never reach `careloop`.
- `prepare(url)` makes the database new and returns its engine. It also points this
  process's `DATABASE_URL` at it, so every part of `app` the evaluation calls, and
  the migrations, use `careloop_eval` and nothing else.
- The DROP names `EVAL_DATABASE`, never the URL's database, so even a caller that
  skipped the check could drop only `careloop_eval`.

It is PostgreSQL with pgvector, as in production, not SQLite: evidence search needs
pgvector. Unit tests use SQLite and never call `prepare`.
"""

import os

from alembic import command
from alembic.config import Config
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL, Engine, create_engine, make_url, text
from sqlalchemy.exc import ArgumentError

from app.config import REPO_ROOT, get_settings
from app.database import get_engine

EVAL_DATABASE = "careloop_eval"
ALEMBIC_INI = REPO_ROOT / "backend" / "alembic.ini"


class EvalDatabaseError(Exception):
    """The evaluation database is not set, or not safe to drop. Plain words."""


class EvalSettings(BaseSettings):
    """The evaluation's settings. They are not in `app.config.Settings`, because the
    running app never reads them."""

    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    # Written without a password, such as postgresql+psycopg://careloop@localhost:5433/
    # careloop_eval, so no file holds a password inside a URL.
    eval_database_url: str | None = None
    # The Compose database's password: the variable docker-compose.yml sets it from,
    # so it is written once. It fills in a URL that has none.
    postgres_password: str | None = None


def eval_database_url() -> URL:
    settings = EvalSettings()
    url = checked(settings.eval_database_url)
    if url.password is None and settings.postgres_password:
        url = url.set(password=settings.postgres_password)
    return url


def checked(url: str | None) -> URL:
    if not url:
        raise EvalDatabaseError(
            "Set EVAL_DATABASE_URL to the evaluation database, for example "
            f"postgresql+psycopg://careloop@localhost:5433/{EVAL_DATABASE}, and "
            "POSTGRES_PASSWORD to its password (see .env.example)."
        )
    try:
        parsed = make_url(url)
    except ArgumentError as error:
        raise EvalDatabaseError("EVAL_DATABASE_URL is not a database URL.") from error
    if parsed.database != EVAL_DATABASE:
        raise EvalDatabaseError(
            f"EVAL_DATABASE_URL names the database {parsed.database!r}. The evaluation "
            f"drops and recreates its database, so it runs only against one named "
            f"exactly {EVAL_DATABASE!r}."
        )
    if parsed.query:
        # The driver lets the query override the path: ".../careloop_eval?dbname=careloop"
        # connects to careloop. The local database needs no parameters, so allow none.
        raise EvalDatabaseError(
            "EVAL_DATABASE_URL must have no query parameters (such as ?dbname=), "
            "because they can name another database."
        )
    return parsed


def maintenance_url(url: URL) -> URL:
    """The same server and user, on the `postgres` database: a database cannot be
    dropped from a connection to itself."""
    return url.set(database="postgres")


def prepare(url: URL) -> Engine:
    url = checked(url.render_as_string(hide_password=False))  # never trust the caller
    server = create_engine(maintenance_url(url), isolation_level="AUTOCOMMIT")
    try:
        with server.connect() as connection:
            connection.execute(text(f'DROP DATABASE IF EXISTS "{EVAL_DATABASE}" WITH (FORCE)'))
            connection.execute(text(f'CREATE DATABASE "{EVAL_DATABASE}"'))
    finally:
        server.dispose()
    use_for_this_process(url)
    command.upgrade(Config(str(ALEMBIC_INI)), "head")
    return get_engine()


def use_for_this_process(url: URL) -> None:
    """`app` reads its database from `DATABASE_URL` through cached settings and a
    cached engine; reset both, so the next use sees `url`."""
    os.environ["DATABASE_URL"] = url.render_as_string(hide_password=False)
    get_settings.cache_clear()
    get_engine.cache_clear()
