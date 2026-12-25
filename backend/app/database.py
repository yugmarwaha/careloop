"""The PostgreSQL connection: the table base class, the column helpers every table
module shares, the engine and the session dependency."""

from collections.abc import Callable, Generator
from datetime import datetime
from enum import StrEnum
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy import DateTime, Engine, Enum, create_engine, func
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from app.config import get_settings


class Base(DeclarativeBase):
    """Every table model inherits from this, so Alembic sees it in `Base.metadata`."""


def enum_column(enum: type[StrEnum]) -> Enum:
    """Stored as the enum's value in a VARCHAR, so adding a value needs no migration.
    The Pydantic models reject unknown values before they are stored."""
    return Enum(
        enum,
        values_callable=lambda e: [m.value for m in e],
        native_enum=False,
        length=32,
        name=enum.__name__.lower(),
    )


def created_at_column() -> Mapped[datetime]:
    """Set by the database when the row is inserted."""
    return mapped_column(DateTime(timezone=True), server_default=func.now())


def insert_for(session: Session) -> Callable[..., Any]:
    """The `insert` of the session's database, for an insert with `ON CONFLICT`:
    PostgreSQL's in the app, SQLite's in the tests. Both spell it the same way."""
    if session.get_bind().dialect.name == "postgresql":
        return postgresql.insert
    return sqlite.insert


@lru_cache
def get_engine() -> Engine:
    # Built on first use, not at import, so tests and tools can import the app
    # without a database or a DATABASE_URL.
    return create_engine(get_settings().database_url, pool_pre_ping=True)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency: one session per request, closed when the request ends."""
    with Session(get_engine(), autoflush=False, expire_on_commit=False) as session:
        yield session


# What a route declares to get its session: `def route(db: DbSession)`.
DbSession = Annotated[Session, Depends(get_db)]
