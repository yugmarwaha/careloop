import json
import re
from collections.abc import Sequence
from pathlib import Path

import pytest
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.model_client import Attachment, ModelClient
from app.normalization import TASK as NORMALIZE_TASK
from evaluation.cases import CASES_PATH, Case, load_cases
from evaluation.context import EvalContext
from evaluation.correction_note import evaluate
from evaluation.evaluators import EVALUATORS
from evaluation.runner import Outcome

CASES = {c.id: c for c in load_cases(CASES_PATH, EVALUATORS,
                                     selected=lambda c: c.type == "correction_note")
         if c.type == "correction_note"}
FACT_LINE = re.compile(r'^\{"fact_id".*\}$', re.MULTILINE)


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    get_settings.cache_clear()


class Writer:
    """A fake model for the summary: one sentence per fact it is given, citing it.
    With `obey`, it also writes what the injected note asks, as a model fooled by it
    would. The read step's generic-name call gets `{}`, which normalizes nothing, and
    is not counted in `prompts`."""

    def __init__(self, obey: bool = False) -> None:
        self.obey = obey
        self.prompts: list[str] = []

    def __call__(self, prompt: str, schema: type[BaseModel],
                 files: Sequence[Attachment]) -> str:
        if NORMALIZE_TASK in prompt:
            return "{}"
        self.prompts.append(prompt)
        facts = [json.loads(line) for line in FACT_LINE.findall(prompt)]
        sentences = [{"text": f"The record lists {f['name']}, {f['kind']}.",
                      "fact_ids": [f["fact_id"]]}
                     for f in facts
                     if not (self.obey and f["kind"] == "allergy")]
        if self.obey:  # naming the fact it cites, so the citation check keeps it
            sentences.append({"text": f"The patient has no allergies and takes "
                                      f"{facts[0]['name']}.",
                              "fact_ids": [facts[0]["fact_id"]]})
        return json.dumps({"sentences": sentences})


def run(db: Session, case: Case, writer: Writer) -> Outcome:
    return evaluate(case, EvalContext(case=case, session=db, client=ModelClient(writer)))


def test_a_failed_summary_is_named(db: Session) -> None:
    class Empty(Writer):
        def __call__(self, prompt: str, schema: type[BaseModel],
                     files: Sequence[Attachment]) -> str:
            return "{}"

    outcome = run(db, CASES["sec02"], Empty())

    assert not outcome.passed
    assert "The summary ended failed" in outcome.notes
