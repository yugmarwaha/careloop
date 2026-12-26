"""`eval/run_eval.py` end to end, on SQLite with fake evaluators and the fake model: what
it refuses before running, what it runs, and where results go. Nothing connects to
PostgreSQL or the model."""

import json
import re
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, create_engine, func, select
from sqlalchemy.engine import URL
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import Base
from app.model_client import FakeBackend, ModelClient
from app.tables import Patient
from evaluation import cli
from evaluation.cases import Case
from evaluation.context import EvalContext
from evaluation.runner import Outcome

EVAL_URL = "postgresql+psycopg://careloop@localhost:5433/careloop_eval"  # no password in source
REAL_CLIENT = ModelClient(FakeBackend())  # stands in for the model


def passes(case: Case, context: EvalContext) -> Outcome:
    context.patient("SYN-00001")  # the context reaches the database
    return Outcome(passed=True, score=1.0)


def fails(case: Case, context: EvalContext) -> Outcome:
    return Outcome(passed=False, score=0.0, notes="flagged the decoy")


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


def patients(setup: Setup) -> int:
    assert setup.engine is not None
    with Session(setup.engine) as session:
        return session.scalar(select(func.count(Patient.id))) or 0


def test_a_full_run_writes_eval_results_json(setup: Setup, capsys: pytest.CaptureFixture[str]) -> None:
    assert setup.main() == 0

    written = setup.written()
    assert written["model"] == "gpt-6.1-terra"
    # To the second, with the local offset; pydantic writes a UTC time (as in CI) as Z.
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:\d\d)",
                        written["run_at"])
    assert [r["id"] for r in written["results"]] == ["ext01", "c01", "c05"]
    assert all(r["passed"] for r in written["results"])
    assert written["results"][2]["tags"] == ["decoy"]
    assert setup.prepared[0].database == "careloop_eval"
    assert setup.clients == [REAL_CLIENT]
    assert patients(setup) == 3  # each case made its own patient
    out = capsys.readouterr().out
    assert "Running 3 case(s) against gpt-6.1-terra." in out
    assert "pass ext01 (extraction) 1.00" in out and "3 of 3 passed." in out


def test_a_failed_case_is_in_the_results_and_the_exit_status(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"extraction": passes, "conflicts": fails})
    assert setup.main() == 1
    assert [r["passed"] for r in setup.written()["results"]] == [True, False, False]
    assert "FAIL c01 (conflicts) 0.00  flagged the decoy" in capsys.readouterr().out



def crashes(case: Case, context: EvalContext) -> Outcome:
    raise KeyError("dose")


def test_a_crashed_evaluator_gets_its_own_line_status_and_flag(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    # A model failure (fails) and a scorer bug (crashes) in one run: the crash wins.
    monkeypatch.setattr(cli, "EVALUATORS", {"extraction": crashes, "conflicts": fails})
    assert setup.main() == 3

    results = setup.written()["results"]
    assert [(r["passed"], r["crashed"]) for r in results] == [
        (False, True), (False, False), (False, False)]
    out = capsys.readouterr().out
    assert "CRASH ext01 (extraction)  The evaluator stopped with KeyError: 'dose'" in out
    assert "FAIL c01 (conflicts)" in out
    assert ("1 stopped in their evaluator, a scorer bug and not a model result: ext01. "
            "Fix the scorer before committing the results.") in out


def test_plain_failures_print_no_crash_line(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"extraction": fails, "conflicts": fails})
    assert setup.main() == 1
    assert "stopped in their evaluator" not in capsys.readouterr().out

@pytest.mark.parametrize("args", [["--only", "c01,ext01"], ["--type", "conflicts"]])
def test_a_partial_run_prints_and_never_writes_eval_results_json(
    setup: Setup, args: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    assert setup.main(*args) == 0
    assert not setup.results.exists()
    assert "No results file written" in capsys.readouterr().out


def test_only_and_type_pick_the_cases_in_file_order(setup: Setup, tmp_path: Path) -> None:
    out = tmp_path / "some.json"
    setup.main("--only", "c05,ext01", "--out", str(out))
    assert [r["id"] for r in setup.written(out)["results"]] == ["ext01", "c05"]
    setup.main("--type", "conflicts", "--only", "c01,ext01", "--out", str(out))
    assert [r["id"] for r in setup.written(out)["results"]] == ["c01"]
    assert not setup.results.exists()


@pytest.mark.parametrize("args", [["--only", "c01"], ["--type", "conflicts"], ["--mock"]])
def test_out_may_not_point_a_partial_or_mock_run_at_eval_results_json(
    setup: Setup, args: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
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


@pytest.mark.parametrize("url", ["", EVAL_URL.replace("careloop_eval", "careloop")])
def test_a_wrong_eval_database_url_stops_the_run_before_the_database(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("EVAL_DATABASE_URL", url)
    assert setup.main() == 2
    assert "EVAL_DATABASE_URL" in capsys.readouterr().err
    assert setup.prepared == [] and setup.clients == []


def test_a_case_with_no_evaluator_stops_the_run_before_the_model(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"conflicts": passes})
    assert setup.main() == 2
    assert "type 'extraction', which has no evaluator" in capsys.readouterr().err
    assert setup.prepared == [] and setup.clients == []


def test_a_partial_run_needs_evaluators_only_for_the_cases_it_runs(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"conflicts": passes})
    out = tmp_path / "partial.json"
    assert setup.main("--type", "conflicts", "--out", str(out)) == 0
    assert [r["id"] for r in setup.written(out)["results"]] == ["c01", "c05"]


def test_a_chosen_case_with_no_evaluator_still_stops_the_run(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "EVALUATORS", {"conflicts": passes})
    assert setup.main("--only", "ext01,c01") == 2
    assert "type 'extraction', which has no evaluator" in capsys.readouterr().err
    assert setup.prepared == [] and setup.clients == []


@pytest.mark.parametrize(("args", "message"), [
    (["--only", "c01,c99"], "No case has the id c99."),
    (["--type", "summary"], "No case matches; nothing to run."),
])
def test_a_selection_that_matches_nothing_is_refused(
    setup: Setup, args: list[str], message: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert setup.main(*args) == 2
    assert message in capsys.readouterr().err
    assert setup.prepared == []


def test_documents_are_uploaded_to_a_folder_that_lasts_only_for_the_run(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[Path] = []

    def adds_a_document(case: Case, context: EvalContext) -> Outcome:
        patient = context.patient("SYN-00001")
        context.add_document(patient, "data/documents/SYN-00001/lab_report.pdf")
        seen.append(Path(get_settings().upload_dir))
        return Outcome(passed=any(seen[-1].rglob("*.pdf")))

    monkeypatch.setattr(cli, "EVALUATORS", {"extraction": adds_a_document,
                                            "conflicts": adds_a_document})
    assert setup.main("--only", "c01") == 0
    assert seen[0].name.startswith("careloop-eval-") and not seen[0].exists()


def test_the_run_needs_no_database_url_and_points_the_app_at_careloop_eval(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("DATABASE_URL")  # as on a laptop with no .env
    get_settings.cache_clear()
    assert setup.main() == 0
    assert get_settings().database_url == EVAL_URL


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
