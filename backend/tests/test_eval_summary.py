import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.model_client import Attachment, ModelClient, ModelUnavailableError
from evaluation import summary
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS, selected=lambda c: c.type == "summary")
         if c.type == "summary"}


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


class FaithfulModel:
    """Writes one sentence per fact it is given, saying only what the fact says and
    citing it, as the summary prompt asks. `extra` sentences are added, each citing the
    first fact, to play a model that strays; `fails` plays one that is down."""

    def __init__(self, extra: Sequence[str] = (), fails: bool = False):
        self.extra, self.fails = extra, fails

    def __call__(self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]) -> str:
        if self.fails:
            raise ModelUnavailableError("down")
        facts = [json.loads(line) for line in prompt.splitlines() if line.startswith('{"fact_id"')]
        sentences = [{"text": words(f), "fact_ids": [f["fact_id"]]} for f in facts]
        sentences += [{"text": text, "fact_ids": [facts[0]["fact_id"]]} for text in self.extra]
        return json.dumps({"sentences": sentences})


def words(fact: dict[str, Any]) -> str:
    amount = [f"{fact[k]:g}" for k in ("dose", "value") if fact.get(k) is not None]
    rest = [fact.get(k) for k in ("dose_unit_text", "value_unit_text", "frequency")]
    return " ".join([fact["name"], *amount, *(r for r in rest if r)]) + "."


def run(db: Session, case: Case, model: FaithfulModel | None = None) -> Outcome:
    context = EvalContext(case=case, session=db, client=ModelClient(model or FaithfulModel()))
    return summary.evaluate(case, context)


@pytest.mark.parametrize("case_id", sorted(CASES))
def test_every_case_passes_with_a_faithful_model(db: Session, case_id: str) -> None:
    outcome = run(db, CASES[case_id])
    assert (outcome.passed, outcome.score) == (True, 1.0), outcome.notes
