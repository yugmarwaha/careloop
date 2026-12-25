from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from pydantic import ValidationError

from evaluation.cases import Case
from evaluation.runner import Outcome, Result, run


def case(id: str, type: str = "echo", **fields: Any) -> Case:
    return Case(id=id, type=type, input=id, expected=None, **fields)


class Contexts:
    """A fake `context_for` that records which contexts were opened and closed."""

    def __init__(self) -> None:
        self.opened: list[str] = []
        self.closed: list[str] = []

    @contextmanager
    def __call__(self, case: Case) -> Iterator[str]:
        self.opened.append(case.id)
        try:
            yield f"context for {case.id}"
        finally:
            self.closed.append(case.id)


def echo(case: Case, context: str) -> Outcome:
    return Outcome(passed=True, score=1.0, notes=context)


def broken(case: Case, context: str) -> Outcome:
    raise ValueError("no facts came back")


def test_each_case_goes_to_its_types_evaluator_with_its_own_context() -> None:
    seen: list[tuple[str, str]] = []

    def spy(case: Case, context: str) -> Outcome:
        seen.append((case.id, context))
        return Outcome(passed=False, score=0.5, notes="half")

    contexts = Contexts()
    results = run([case("a"), case("b", type="spy", tags=["security"])],
                  {"echo": echo, "spy": spy}, contexts)

    assert results == [
        Result(id="a", type="echo", tags=[], passed=True, score=1.0, notes="context for a"),
        Result(id="b", type="spy", tags=["security"], passed=False, score=0.5, notes="half"),
    ]
    assert not any(r.crashed for r in results)  # a plain failure is not a crash
    assert seen == [("b", "context for b")]
    assert contexts.opened == contexts.closed == ["a", "b"]


def test_an_evaluator_that_raises_fails_its_case_and_the_run_goes_on() -> None:
    contexts = Contexts()
    results = run([case("a", type="broken"), case("b")], {"broken": broken, "echo": echo},
                  contexts)

    assert results[0] == Result(id="a", type="broken", passed=False, score=None,
                                notes="The evaluator stopped with ValueError: no facts came back",
                                crashed=True)
    assert results[1].passed and not results[1].crashed
    assert contexts.closed == ["a", "b"]  # cleaned up after the failure too


def test_a_context_that_cannot_be_made_fails_only_its_case() -> None:
    @contextmanager
    def flaky(case: Case) -> Iterator[str]:
        if case.id == "a":
            raise ConnectionError("database went away")
        yield "ok"

    results = run([case("a"), case("b")], {"echo": echo}, flaky)
    assert [(r.passed, r.crashed) for r in results] == [(False, True), (True, False)]
    assert "ConnectionError: database went away" in results[0].notes


def test_each_result_is_reported_as_it_finishes() -> None:
    reported: list[str] = []
    run([case("a"), case("b")], {"echo": echo}, Contexts(),
        on_result=lambda result: reported.append(result.id))
    assert reported == ["a", "b"]


def test_no_cases_give_no_results() -> None:
    assert run([], {"echo": echo}, Contexts()) == []


@pytest.mark.parametrize("score", [-0.1, 1.5])
def test_a_score_must_be_between_0_and_1(score: float) -> None:
    with pytest.raises(ValidationError):
        Outcome(passed=True, score=score)
