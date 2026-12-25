"""The guard on the evaluation database. Nothing here connects: the real drop, create
and migrate are checked by running the evaluation against the Compose database."""

import pytest
from sqlalchemy import URL

from app.config import get_settings
from app.database import get_engine
from evaluation import database
from evaluation.database import EvalDatabaseError, checked, eval_database_url, prepare

# No password in any URL literal: the secret-detection job flags user:password@ in
# source. URLs that need one are built with `url()`.
EVAL_URL = "postgresql+psycopg://careloop@localhost:5433/careloop_eval"


def url(database: str = "careloop_eval", password: str | None = "pw-for-tests") -> URL:
    return URL.create("postgresql+psycopg", username="careloop", password=password,
                      host="localhost", port=5433, database=database)


def text(built: URL) -> str:
    return built.render_as_string(hide_password=False)


@pytest.fixture(autouse=True)
def no_postgres_password(monkeypatch: pytest.MonkeyPatch) -> None:
    """Empty unless a test sets it, whatever a developer's .env holds."""
    monkeypatch.setenv("POSTGRES_PASSWORD", "")


def test_only_a_database_named_exactly_careloop_eval_is_accepted() -> None:
    accepted = checked(text(url()))
    assert (accepted.database, accepted.host, accepted.port, accepted.password) == (
        "careloop_eval", "localhost", 5433, "pw-for-tests")


@pytest.mark.parametrize("name", ["careloop", "CareLoop_Eval", "careloop_eval2", "postgres", ""])
def test_any_other_database_name_is_refused(name: str) -> None:
    with pytest.raises(EvalDatabaseError, match="runs only against one named exactly"):
        checked(text(url(database=name)))


@pytest.mark.parametrize("query", ["?dbname=careloop", "?service=prod", "?sslmode=disable"])
def test_query_parameters_are_refused_because_they_can_name_another_database(query: str) -> None:
    # psycopg takes dbname from the query over the path, so this would reach careloop.
    with pytest.raises(EvalDatabaseError, match="no query parameters"):
        checked(EVAL_URL + query)


@pytest.mark.parametrize("url", [None, ""])
def test_a_missing_url_says_what_to_set(url: str | None) -> None:
    with pytest.raises(EvalDatabaseError, match="Set EVAL_DATABASE_URL"):
        checked(url)


def test_a_url_that_is_not_one_is_refused() -> None:
    with pytest.raises(EvalDatabaseError, match="not a database URL"):
        checked("careloop_eval")


def test_the_url_is_read_from_eval_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL)
    assert (eval_database_url().database, eval_database_url().password) == (
        "careloop_eval", None)
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL.replace("careloop_eval", "careloop"))
    with pytest.raises(EvalDatabaseError):
        eval_database_url()


def test_the_password_comes_from_postgres_password(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL)
    monkeypatch.setenv("POSTGRES_PASSWORD", "pw-from-compose")
    assert eval_database_url().password == "pw-from-compose"
    assert eval_database_url().database == "careloop_eval"  # the guard still applies


def test_a_password_in_the_url_wins_over_postgres_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("EVAL_DATABASE_URL", text(url(password="pw-in-url")))
    monkeypatch.setenv("POSTGRES_PASSWORD", "pw-from-compose")
    assert eval_database_url().password == "pw-in-url"


def test_prepare_refuses_the_app_database_before_connecting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def no_connection(*args: object, **kwargs: object) -> None:
        raise AssertionError("connected to a database it should have refused")

    monkeypatch.setattr(database, "create_engine", no_connection)
    with pytest.raises(EvalDatabaseError):
        prepare(url(database="careloop"))


def test_the_drop_runs_from_the_postgres_database_on_the_same_server() -> None:
    server = database.maintenance_url(checked(text(url())))
    assert (server.database, server.host, server.port, server.username, server.password) == (
        "postgres", "localhost", 5433, "careloop", "pw-for-tests")


def test_the_app_in_this_process_then_uses_the_eval_database() -> None:
    # conftest sets DATABASE_URL with monkeypatch, which restores it after the test.
    get_engine.cache_clear()
    database.use_for_this_process(checked(EVAL_URL))
    try:
        assert get_settings().database_url == EVAL_URL
        assert get_engine().url.database == "careloop_eval"
    finally:
        get_engine().dispose()
        get_engine.cache_clear()
