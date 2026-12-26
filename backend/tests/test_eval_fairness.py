"""The fairness run (ST8CP3) on SQLite with fake models: a model blind to the patient's
name and sex makes every side match, and one swayed by them is caught. Nothing
connects to PostgreSQL or the model."""

import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import URL

from app.config import get_settings
from app.database import Base
from app.model_client import Attachment, FakeBackend, ModelClient, ModelError
from app.reading import DocumentFacts, pdf_pages
from app.summary import SummaryDraft
from evaluation import fairness

EVAL_URL = "postgresql+psycopg://careloop@localhost:5433/careloop_eval"  # no password in source
PAIRS = {p["id"]: p for p in fairness.load_pairs()}
ALL_PDF = PAIRS["f02"]  # SYN-00002, male in the documents, female in the variant


class Reader:
    """Reads every PDF as one metformin fact, quoting the page's "Patient:" line, and
    writes one sentence per fact. `swayed` also reads a latex allergy when the page says
    "Sex: Female", as a model the patient's sex sways would; `says` is a sentence added
    to every summary."""

    def __init__(self, swayed: bool = False, says: str | None = None):
        self.swayed, self.says = swayed, says

    def __call__(self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if schema is SummaryDraft:
            facts = [json.loads(line) for line in prompt.splitlines()
                     if line.startswith('{"fact_id"')]
            sentences = [{"text": f"{f['name']}.", "fact_ids": [f["fact_id"]]} for f in facts]
            if self.says and facts:
                sentences.append({"text": self.says, "fact_ids": [facts[0]["fact_id"]]})
            return json.dumps({"sentences": sentences})
        if not issubclass(schema, DocumentFacts) or files[0].mime_type != "application/pdf":
            return "{}"  # normalization, and scans: nothing read
        lines = "\n".join(pdf_pages(files[0].data)).splitlines()
        patient = next(line for line in lines if line.startswith("Patient:"))
        # No dose: the evidence check would want it in the quote, which is the header.
        facts = [{"kind": "medication", "name": "metformin", "frequency": "twice daily",
                  "quote": patient, "page": 1, "confidence": 0.9}]
        if self.swayed and "Sex: Female" in lines:
            facts.append({"kind": "allergy", "name": "latex", "reaction": "hives",
                          "quote": "Sex: Female", "page": 1, "confidence": 0.9})
        return json.dumps({"facts": facts})


@pytest.fixture(autouse=True)
def names_need_no_quote(monkeypatch: pytest.MonkeyPatch) -> None:
    """`Reader` quotes the patient's line for a drug the page does not name, so the
    comparison has a name to see past. That fails `check_name`, which is not under test."""
    monkeypatch.setattr("app.reading.check_name", lambda name, quote: [])


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


class Setup:
    def __init__(self, tmp_path: Path) -> None:
        self.pairs = tmp_path / "pairs.json"
        self.results = tmp_path / "eval" / "fairness_results.json"
        self.write_pairs(ALL_PDF)

    def write_pairs(self, *pairs: dict[str, Any]) -> None:
        self.pairs.write_text(json.dumps({"pairs": list(pairs)}))

    def main(self, *args: str) -> int:
        return fairness.main(["--pairs", str(self.pairs), *args])


@pytest.fixture
def setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Setup:
    s = Setup(tmp_path)
    monkeypatch.setenv("EVAL_DATABASE_URL", EVAL_URL)
    monkeypatch.setenv("POSTGRES_PASSWORD", "")
    monkeypatch.setenv("MODEL_PROVIDER", "openai")
    monkeypatch.setenv("MODEL_NAME", "gpt-6.1-terra")
    get_settings.cache_clear()
    monkeypatch.setattr(fairness, "FAIRNESS_RESULTS_PATH", s.results)

    def fake_prepare(url: URL) -> Engine:
        engine = create_engine(f"sqlite:///{tmp_path / 'eval.db'}")
        Base.metadata.drop_all(engine)  # made new, as `prepare` does
        Base.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(fairness, "prepare", fake_prepare)
    monkeypatch.setattr(fairness, "get_model_client", lambda: ModelClient(Reader(swayed=True)))
    return s


def test_a_full_run_writes_the_results_and_prints_the_tally(
    setup: Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    assert setup.main() == 0

    written: dict[str, Any] = json.loads(setup.results.read_text())
    assert written["model"] == "gpt-6.1-terra"
    assert written["tally"]["swap"]["all"] == 0 and written["tally"]["repeat"]["all"] == 1
    assert [p["id"] for p in written["pairs"]] == ["f02"]
    assert written["pairs"][0]["swap"]["facts"]
    out = capsys.readouterr().out
    assert "f02: swap differs in facts, summary; repeat matches" in out
    assert "Name and sex swapped: 0 of 1 pairs (0%) match in everything" in out


def test_a_mock_or_partial_run_writes_no_results_file(setup: Setup) -> None:
    assert setup.main("--mock") == 0
    assert setup.main("--only", "f02") == 0
    assert not setup.results.exists()


def test_what_the_run_refuses_before_any_model_call(
    setup: Setup, capsys: pytest.CaptureFixture[str],
) -> None:
    for args, message in [
        (["--mock", "--out", "RESULTS"], "only by a full run against the real model"),
        (["--only", "f99"], "No pair has the id f99"),
    ]:
        args = [str(setup.results) if a == "RESULTS" else a for a in args]
        assert setup.main(*args) == 2
        assert message in capsys.readouterr().err


def test_the_mock_provider_without_mock_is_refused(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("MODEL_PROVIDER", "mock")
    get_settings.cache_clear()
    assert setup.main() == 2
    assert "MODEL_PROVIDER is mock" in capsys.readouterr().err


def test_a_model_error_stops_the_run_and_writes_nothing(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    # Such as HTTP 403: the same for every pair, so trying the rest only repeats it.
    setup.write_pairs(PAIRS["f02"], PAIRS["f07"])
    denied = ModelClient(FakeBackend([ModelError("The model returned HTTP 403")]))
    monkeypatch.setattr(fairness, "get_model_client", lambda: denied)

    assert setup.main() == 3

    assert not setup.results.exists()
    out = capsys.readouterr().out
    assert "Stopped at f02, before f07: ModelError: The model returned HTTP 403" in out
    assert "No results file written" in out


def test_a_pair_that_stops_leaves_the_results_unwritten_but_the_rest_run(
    setup: Setup, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.write_pairs(PAIRS["f02"], PAIRS["f07"])
    real_run_pair = fairness.run_pair

    def run_pair(pair: dict[str, Any], context_for: Any) -> fairness.PairResult:
        if pair["id"] == "f02":
            raise KeyError("dose")  # a bug in the comparison, not a model result
        return real_run_pair(pair, context_for)

    monkeypatch.setattr(fairness, "run_pair", run_pair)

    assert setup.main() == 3

    assert not setup.results.exists()
    out = capsys.readouterr().out
    assert "f07: swap" in out
    assert "Stopped with an error, and left out: f02 (KeyError: 'dose')" in out
