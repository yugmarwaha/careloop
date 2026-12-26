"""`eval/run_eval.py` end to end, on SQLite with fake evaluators and the fake model: what
it refuses before running, what it runs, and where results go. Nothing connects to
PostgreSQL or the model."""

import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import URL
from sqlalchemy.exc import OperationalError

from app.config import get_settings
from app.database import Base
from app.model_client import FakeBackend, ModelClient
from evaluation import cli
from evaluation.cases import Case
from evaluation.context import EvalContext
from evaluation.runner import Outcome

EVAL_URL = "postgresql+psycopg://careloop@localhost:5433/careloop_eval"  # no password in source
REAL_CLIENT = ModelClient(FakeBackend())  # stands in for the model


def passes(case: Case, context: EvalContext) -> Outcome:
    context.patient("SYN-00001")  # the context reaches the database
    return Outcome(passed=True, score=1.0)


class Setup:
    """The paths, the engine `prepare` returned, and what was called."""

    def __init__(self, tmp_path: Path) -> None:
        self.cases = tmp_path / "cases.jsonl"
        self.results = tmp_path / "eval" / "results.json"
        self.engine: Engine | None = None
        self.prepared: list[URL] = []
        self.clients: list[ModelClient] = []

    def write_cases(self, *cases: dict[str, Any]) -> None:
        self.cases.write_text("\n".join(json.dumps(c) for c in cases))

    def main(self, *args: str) -> int:
        return cli.main(["--cases", str(self.cases), *args])

    def written(self, path: Path | None = None) -> dict[str, Any]:
        return json.loads((path or self.results).read_text())


@pytest.fixture
def setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Setup:
    s = Setup(tmp_path)
    s.write_cases(
        {"id": "ext01", "type": "extraction", "input": "x.pdf", "expected": {}},
        {"id": "c01", "type": "conflicts", "input": "y", "expected": []},
        {"id": "c05", "type": "conflicts", "input": "z", "expected": [], "tags": ["decoy"]},
    )
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL)
    monkeypatch.setenv("POSTGRES_PASSWORD", "")  # whatever a developer's .env holds
    monkeypatch.setenv("MODEL_PROVIDER", "openai")
    monkeypatch.setenv("MODEL_NAME", "gpt-6.1-terra")
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))  # restored after the test
    get_settings.cache_clear()
    monkeypatch.setattr(cli, "RESULTS_PATH", s.results)
    monkeypatch.setattr(cli, "EVALUATORS", {"extraction": passes, "conflicts": passes})

    def fake_prepare(url: URL) -> Engine:
        s.prepared.append(url)
        s.engine = create_engine(f"sqlite:///{tmp_path / 'eval.db'}")
        Base.metadata.create_all(s.engine)
        return s.engine

    def fake_client() -> ModelClient:
        s.clients.append(REAL_CLIENT)
        return REAL_CLIENT

    monkeypatch.setattr(cli, "prepare", fake_prepare)
    monkeypatch.setattr(cli, "get_model_client", fake_client)
    return s


def test_out_may_not_point_a_partial_or_mock_run_at_eval_results_json(
    setup: Setup, capsys: pytest.CaptureFixture[str],
) -> None:
    for args in [["--only", "c01"], ["--type", "conflicts"], ["--mock"]]:
        assert setup.main(*args, "--out", str(setup.results)) == 2
        assert "written only by a full run against the real model" in capsys.readouterr().err
        assert not setup.results.exists() and setup.prepared == []


def test_mock_uses_the_fake_model_and_writes_only_with_out(
    setup: Setup, tmp_path: Path
) -> None:
    assert setup.main("--mock") == 0
    assert not setup.results.exists()
    assert setup.clients == []  # the real client was never made

    setup.main("--mock", "--metrics", "--out", str(tmp_path / "mock.json"))
    report = setup.written(tmp_path / "mock.json")
    assert report["model"] == "mock"
    assert all(row["elapsed_ms"] >= 0 for row in report["results"])
    assert all(row["usage"]["responses"] == 0 for row in report["results"])


def test_the_fake_provider_is_refused_without_mock(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("MODEL_PROVIDER", "mock")
    get_settings.cache_clear()
    assert setup.main() == 2
    assert "MODEL_PROVIDER is mock" in capsys.readouterr().err
    assert setup.prepared == [] and not setup.results.exists()


def test_a_wrong_eval_database_url_stops_the_run_before_the_database(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
) -> None:
    for url in ["", EVAL_URL.replace("careloop_eval", "careloop")]:
        monkeypatch.setenv("EVAL_DATABASE_URL", url)
        assert setup.main() == 2
        assert "EVAL_DATABASE_URL" in capsys.readouterr().err
        assert setup.prepared == [] and setup.clients == []


def test_a_chosen_case_with_no_evaluator_still_stops_the_run(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"conflicts": passes})
    assert setup.main("--only", "ext01,c01") == 2
    assert "type 'extraction', which has no evaluator" in capsys.readouterr().err
    assert setup.prepared == [] and setup.clients == []


def test_a_selection_that_matches_nothing_is_refused(
    setup: Setup, capsys: pytest.CaptureFixture[str],
) -> None:
    for args, message in [
        (["--only", "c01,c99"], "No case has the id c99."),
        (["--type", "summary"], "No case matches; nothing to run."),
    ]:
        assert setup.main(*args) == 2
        assert message in capsys.readouterr().err
        assert setup.prepared == []


def test_a_database_it_cannot_open_says_what_to_check(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def refused(url: URL) -> Engine:
        raise OperationalError("connect", {}, Exception("password authentication failed"))

    monkeypatch.setattr(cli, "prepare", refused)
    assert setup.main() == 2
    err = capsys.readouterr().err
    assert "Cannot open careloop_eval: password authentication failed." in err
    assert "is POSTGRES_PASSWORD set?" in err
    assert not setup.results.exists()
