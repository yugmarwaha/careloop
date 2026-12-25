"""The results file, in the course's format (`eval/README.md`): the model, when the
run started, and one entry per case.

`write_results` is the only code that writes it. It writes to a temporary file and
then renames it, so a run stopped partway leaves the last results whole instead of
half a file.
"""

from collections.abc import Sequence
from datetime import datetime
from pathlib import Path

from pydantic import AwareDatetime, BaseModel

from app.config import REPO_ROOT
from evaluation.runner import Result

RESULTS_PATH = REPO_ROOT / "eval" / "results.json"


class ResultsFile(BaseModel):
    model: str  # the model the cases ran against, such as "gemini-3.5-flash-lite"
    run_at: AwareDatetime  # with its UTC offset, as in the course's example
    results: list[Result]


def write_results(path: Path, model: str, run_at: datetime, results: Sequence[Result]) -> None:
    content = ResultsFile(model=model, run_at=run_at, results=list(results))
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".partial")
    partial.write_text(content.model_dump_json(indent=2) + "\n")
    partial.replace(path)
