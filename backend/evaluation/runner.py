"""Running the cases: each through the evaluator for its type, one result per case.

The interface contract:

- An evaluator is `evaluate(case, context) -> Outcome`. It runs the case through the
  pipeline and scores the answer; the runner knows nothing about either.
- `context_for(case)` is a context manager that gives each case its own context and
  cleans up after it, even when the evaluator fails, so one case cannot leave state
  that changes the next.
- `run` returns one `Result` per case, in case order, and never stops early. An
  evaluator or context that raises is a failed case marked `crashed`, with the error
  in `notes`: a
  crash in one scorer must not cost the results of a run already paid for. The
  traceback goes to the log, for whoever fixes the scorer.
"""

import logging
from collections.abc import Callable, Mapping, Sequence
from contextlib import AbstractContextManager, nullcontext
from time import perf_counter

from pydantic import BaseModel, Field

from app.model_usage import Usage, measure_usage
from evaluation.cases import Case

log = logging.getLogger(__name__)


class Outcome(BaseModel):
    """What an evaluator found for one case. `notes` says why, above all on a failure."""

    passed: bool
    score: float | None = Field(default=None, ge=0, le=1)
    notes: str = ""


class Result(BaseModel):
    """One entry of `eval/results.json`: the outcome, with the case's id, type and tags
    so the report can group results without reopening the cases. The fields are in
    the order the file shows them, id first. `crashed` is true when the evaluator
    raised instead of scoring: a bug in the scorer, not something the model did."""

    id: str
    type: str
    tags: list[str] = []
    passed: bool
    score: float | None = Field(default=None, ge=0, le=1)
    notes: str = ""
    crashed: bool = False
    elapsed_ms: float | None = Field(default=None, exclude_if=lambda v: v is None)
    usage: Usage | None = Field(default=None, exclude_if=lambda v: v is None)


type Evaluator[C] = Callable[[Case, C], Outcome]


def run[C](
    cases: Sequence[Case],
    evaluators: Mapping[str, Evaluator[C]],
    context_for: Callable[[Case], AbstractContextManager[C]],
    on_result: Callable[[Result], None] = lambda result: None,
    *, metrics: bool = False,
) -> list[Result]:
    """Every case's result. `on_result` sees each as it finishes, for progress output.
    Every case's type must have an evaluator: `load_cases` checks that first."""
    results = []
    for case in cases:
        evaluate = evaluators[case.type]
        started = perf_counter()
        crashed = False
        try:
            with (measure_usage() if metrics else nullcontext()) as usage, context_for(case) as context:
                outcome = evaluate(case, context)
        except Exception as error:  # a failed case, never a stopped run
            log.warning("Case %s failed in its evaluator", case.id, exc_info=error)
            crashed = True
            outcome = Outcome(passed=False, notes=f"The evaluator stopped with "
                                                  f"{type(error).__name__}: {error}")
        result = Result(id=case.id, type=case.type, tags=case.tags, crashed=crashed,
                        elapsed_ms=round((perf_counter() - started) * 1000, 3) if metrics else None,
                        usage=usage, **outcome.model_dump())
        on_result(result)
        results.append(result)
    return results
