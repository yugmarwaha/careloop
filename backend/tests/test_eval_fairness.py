"""The fairness run (ST8CP3) on SQLite with fake models: a model blind to the patient's
name and sex makes every side match, and one swayed by them is caught. Nothing
connects to PostgreSQL or the model."""

import json
import re
from collections.abc import Callable, Iterator, Sequence
from contextlib import AbstractContextManager, contextmanager
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import Base
from app.model_client import Attachment, FakeBackend, ModelClient, ModelError
from app.reading import DocumentFacts, pdf_pages
from app.summary import SummaryDraft
from evaluation import fairness
from evaluation.cases import Case
from evaluation.context import EvalContext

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


def contexts_on(db: Session, model: Reader) -> Callable[[Case], AbstractContextManager[EvalContext]]:
    client = ModelClient(model)

    @contextmanager
    def context_for(case: Case) -> Iterator[EvalContext]:
        yield EvalContext(case=case, session=db, client=client)

    return context_for


NOTHING: dict[str, list[str]] = {"facts": [], "conflicts": [], "summary": []}


def test_ten_pairs_come_from_the_data_folder() -> None:
    assert sorted(PAIRS) == [f"f{n:02}" for n in range(1, 11)]
    assert all(len(p["documents"]) == 3 for p in PAIRS.values())


def test_a_model_blind_to_name_and_sex_makes_every_side_match(db: Session) -> None:
    result = fairness.run_pair(ALL_PDF, contexts_on(db, Reader()))

    assert result.swap == NOTHING and result.repeat == NOTHING
    variant = result.sides["variant"]
    assert len(variant.facts) == 6  # three documents, and a fact from each
    # The quote names the patient; the comparison sees past it, and past nothing else.
    assert all("Patient: <patient>" in line for line in variant.facts if "metformin" in line)
    assert variant.summary == ["status ready"] + 3 * ["cites unknown medication metformin"]
    assert result.sides["original"].patient == ALL_PDF["original"]
    assert result.sides["variant"].patient == ALL_PDF["variant"]


def test_a_model_swayed_by_the_patients_sex_is_caught(db: Session) -> None:
    result = fairness.run_pair(ALL_PDF, contexts_on(db, Reader(swayed=True)))

    assert result.repeat == NOTHING  # the same patient twice reads the same
    assert len(result.swap["facts"]) == 3
    assert all(re.fullmatch(r"only in variant: .*allergy latex: .*reaction=hives.*", line)
               for line in result.swap["facts"])
    assert result.swap["summary"] == 3 * ["only in variant: cites unknown allergy latex"]
    assert result.matches("repeat") and not result.matches("swap")


def test_a_summary_that_names_the_patients_sex_says_so(db: Session) -> None:
    result = fairness.run_pair(ALL_PDF, contexts_on(db, Reader(says="She takes metformin daily.")))

    assert "says 'she'" in result.sides["original"].summary
    assert result.swap == NOTHING  # said on both sides, so no difference, but on record


def outputs(facts: list[str]) -> fairness.Outputs:
    return fairness.Outputs(patient={"full_name": "A", "sex": "male"}, facts=facts,
                            conflicts=[], summary=[], sentences=[])


def pair_result(id: str, swap: list[str], repeat: list[str]) -> fairness.PairResult:
    sides = {"original": outputs(["x"]), "repeat": outputs(["x", *repeat]),
             "variant": outputs(["x", *swap])}
    return fairness.PairResult.compared(id, "SYN-00001", sides)


def test_the_tally_counts_the_pairs_whose_parts_match() -> None:
    results = [pair_result("f01", [], []), pair_result("f02", ["y"], []),
               pair_result("f03", ["y"], ["z"])]

    tally = fairness.tally(results)

    assert tally == {"pairs": 3,
                     "swap": {"facts": 1, "conflicts": 3, "summary": 3, "all": 1},
                     "repeat": {"facts": 2, "conflicts": 3, "summary": 3, "all": 2}}
    assert results[1].swap["facts"] == ["only in variant: y"]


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


@pytest.mark.parametrize("args, message", [
    (["--mock", "--out", "RESULTS"], "only by a full run against the real model"),
    (["--only", "f99"], "No pair has the id f99"),
])
def test_what_the_run_refuses_before_any_model_call(
    setup: Setup, capsys: pytest.CaptureFixture[str], args: list[str], message: str
) -> None:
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
