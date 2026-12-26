"""The guard on the evaluation database. Nothing here connects: the real drop, create
and migrate are checked by running the evaluation against the Compose database."""

import pytest
from sqlalchemy import URL

from evaluation import database
from evaluation.database import EvalDatabaseError, checked, eval_database_url, prepare

# No password in any URL literal: the secret-detection job flags user:password@ in
# source. URLs that need one are built with `url()`.
EVAL_URL = "postgresql+psycopg://careloop@localhost:5433/careloop_eval"


def url(database: str = "careloop_eval", password: str | None = "pw-for-tests") -> URL:
    return URL.create("postgresql+psycopg", username="careloop", password=password,
                      host="localhost", port=5433, database=database)


@pytest.fixture(autouse=True)
def no_postgres_password(monkeypatch: pytest.MonkeyPatch) -> None:
    """Empty unless a test sets it, whatever a developer's .env holds."""
    monkeypatch.setenv("POSTGRES_PASSWORD", "")


def test_only_the_exact_eval_database_without_query_overrides_is_allowed() -> None:
    assert checked(EVAL_URL).database == "careloop_eval"
    for name in ["careloop", "CareLoop_Eval", "careloop_eval2", "postgres", ""]:
        with pytest.raises(EvalDatabaseError, match="runs only against one named exactly"):
            checked(url(database=name).render_as_string(hide_password=False))
    for query in ["?dbname=careloop", "?service=prod", "?sslmode=disable"]:
        with pytest.raises(EvalDatabaseError, match="no query parameters"):
            checked(EVAL_URL + query)


def test_a_url_that_is_not_one_is_refused() -> None:
    with pytest.raises(EvalDatabaseError, match="not a database URL"):
        checked("careloop_eval")


def test_the_password_comes_from_postgres_password(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL)
    monkeypatch.setenv("POSTGRES_PASSWORD", "pw-from-compose")
    assert eval_database_url().password == "pw-from-compose"
    assert eval_database_url().database == "careloop_eval"  # the guard still applies


def test_prepare_refuses_the_app_database_before_connecting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def no_connection(*args: object, **kwargs: object) -> None:
        raise AssertionError("connected to a database it should have refused")

    monkeypatch.setattr(database, "create_engine", no_connection)
    with pytest.raises(EvalDatabaseError):
        prepare(url(database="careloop"))
