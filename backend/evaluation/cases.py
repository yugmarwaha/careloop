"""The evaluation cases: what a line of `eval/cases.jsonl` may hold, and the loader.

`load_cases(path, types, selected)` returns every case, or raises `CaseError` naming
every bad line at once. It rejects a case the run will include (`selected`) whose
`type` is not in `types`, the types that have an evaluator, so a typo or a missing
scorer stops the run before any model call instead of costing a full run that cannot
be scored. A case the run leaves out is checked for everything but its type, so cases
can merge before their scorer without stopping a run of the other types (decision
sbhargava24/010).

The fields are the course's (`eval/README.md`) plus CareLoop's `type`, which picks the
evaluator, and `notes`. Unknown fields are refused, so a misspelt `critera` is caught
rather than silently ignored.
"""

import json
from collections.abc import Callable, Collection
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.config import REPO_ROOT

CASES_PATH = REPO_ROOT / "eval" / "cases.jsonl"


class Case(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    type: str = Field(min_length=1)
    # Text, an object with several fields, or a file path from the repository root,
    # such as "data/documents/SYN-00006/prescription.pdf". Each evaluator reads its own.
    input: str | dict[str, Any]
    # One of `expected` and `criteria` is required; `expected` may be empty, such as
    # [] for a decoy that must produce no conflict, so presence is what counts.
    expected: Any = None
    criteria: list[str] | None = Field(default=None, min_length=1)
    tags: list[str] = []
    notes: str | None = None

    @model_validator(mode="after")
    def _has_expected_or_criteria(self) -> "Case":
        if not {"expected", "criteria"} & self.model_fields_set:
            raise ValueError("needs `expected` or `criteria`")
        return self


class CaseError(Exception):
    """The cases file cannot be run. `str(error)` lists every problem, one per line."""


def load_cases(
    path: Path, types: Collection[str], selected: Callable[[Case], bool] = lambda case: True
) -> list[Case]:
    """Every case in `path`, in file order, including those `selected` leaves out.
    Blank lines are skipped. By default the run includes every case."""
    name = _shown(path)
    if not path.is_file():
        raise CaseError(f"{name} does not exist.")

    cases: list[Case] = []
    problems: list[str] = []
    first_line: dict[str, int] = {}
    for number, line in enumerate(path.read_text().splitlines(), start=1):
        if not line.strip():
            continue
        try:
            case = Case.model_validate(json.loads(line))
        except json.JSONDecodeError as error:
            problems.append(f"line {number}: not valid JSON ({error.msg}).")
            continue
        except ValidationError as error:
            problems.extend(f"line {number}: {_described(e)}." for e in error.errors())
            continue
        if case.id in first_line:
            problems.append(f"line {number}: id {case.id!r} is already used on line "
                            f"{first_line[case.id]}.")
            continue
        first_line[case.id] = number
        if selected(case) and case.type not in types:
            known = ", ".join(sorted(types)) or "none yet"
            problems.append(f"line {number}: case {case.id!r} has type {case.type!r}, "
                            f"which has no evaluator (known: {known}).")
            continue
        cases.append(case)

    if problems:
        raise CaseError(f"{name} has {len(problems)} problem(s):\n" + "\n".join(problems))
    return cases


def _described(error: Any) -> str:
    where = ".".join(str(part) for part in error["loc"])
    message = str(error["msg"]).removeprefix("Value error, ")  # our own validator's words
    return f"{where}: {message}" if where else message


def _shown(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(REPO_ROOT))
    except ValueError:
        return str(path)
