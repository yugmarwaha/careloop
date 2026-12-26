import json
import math
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from datetime import date
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from sqlalchemy.sql.compiler import SQLCompiler
from sqlalchemy.sql.elements import BinaryExpression

# Registers every table on Base.metadata.
import app.audit
import app.chunks
import app.concerns
import app.conflicts
import app.fact_review
import app.normalization
import app.patients
import app.portal
import app.reading
import app.summary
import app.tables
from app.config import get_settings
from app.database import Base, get_db


@pytest.fixture(autouse=True)
def settings_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Settings need a DATABASE_URL to load, as in production. Tests never connect
    with this one; a test that needs other values sets them and clears the cache."""
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://test@db.invalid/careloop")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def normalization_jobs(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The patients a fact review queued normalization for. Recorded instead of sent,
    so no test reaches a real Redis."""
    queued: list[int] = []
    monkeypatch.setattr(app.fact_review, "enqueue_normalization", queued.append)
    return queued


@pytest.fixture
def fixed_today(monkeypatch: pytest.MonkeyPatch) -> date:
    """The date the app takes as today when it checks a birth date or a document's
    date. A test of "not in the future" uses this, never `date.today()`: the real date
    can change between the test working out tomorrow and the app checking it."""
    today = date(2026, 11, 20)

    class FixedDate(date):
        @classmethod
        def today(cls) -> date:  # type: ignore[override]
            return today

    monkeypatch.setattr(app.patients, "date", FixedDate)
    monkeypatch.setattr(app.portal, "date", FixedDate)
    monkeypatch.setattr(app.reading, "date", FixedDate)
    return today


@contextmanager
def empty_database() -> Iterator[Session]:
    """An empty database for table and API tests: SQLite in memory with foreign keys
    on, so no PostgreSQL is needed and the constraints still hold. JSONB falls back to
    JSON. One shared connection (StaticPool), because the test client runs endpoints
    on another thread and each new SQLite connection would be a new, empty database."""
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    event.listen(engine, "connect", _prepare_sqlite)
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        yield session


@pytest.fixture
def fresh_db() -> Callable[[], AbstractContextManager[Session]]:
    return empty_database


@pytest.fixture
def db() -> Iterator[Session]:
    with empty_database() as session:
        yield session


def _prepare_sqlite(connection: Any, _: object) -> None:
    connection.execute("PRAGMA foreign_keys=ON")


@event.listens_for(Engine, "connect")
def _register_cosine_distance(connection: Any, _: object) -> None:
    """Every SQLite connection any test opens, not only `db`'s, can run the search's
    query, since reading a document searches for the contradiction check."""
    if isinstance(connection, sqlite3.Connection):
        connection.create_function("cosine_distance", 2, _cosine_distance, deterministic=True)


# pgvector's cosine distance on SQLite, so the search's own query runs in the tests:
# `<=>` becomes a call to `cosine_distance`, which `_register_cosine_distance`
# registers. Every other operator compiles as usual. test_search.py checks the SQL
# PostgreSQL gets.
@compiles(BinaryExpression, "sqlite")
def _vector_operator_on_sqlite(element: BinaryExpression[Any], compiler: SQLCompiler,
                               **kw: Any) -> str:
    if getattr(element.operator, "opstring", None) == "<=>":
        left = compiler.process(element.left, **kw)
        right = compiler.process(element.right, **kw)
        return f"cosine_distance({left}, {right})"
    return compiler.visit_binary(element, **kw)


def _cosine_distance(left: str, right: str) -> float:
    """1 minus the cosine of the angle between two vectors stored as "[x, y, ...]"."""
    a, b = json.loads(left), json.loads(right)
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return 1 - dot / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)))


@pytest.fixture
def client_for(db: Session) -> Callable[[FastAPI], TestClient]:
    """`client_for(app)` is a test client whose requests use the `db` session. It
    speaks HTTPS, so it sends back the Secure session cookie as a browser would."""

    def make(app: FastAPI) -> TestClient:
        app.dependency_overrides[get_db] = lambda: db
        return TestClient(app, base_url="https://testserver")

    return make
