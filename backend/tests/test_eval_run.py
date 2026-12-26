from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from evaluation.cases import Case
from evaluation.runner import Outcome, run


def case(id: str, type: str = "echo", **fields: Any) -> Case:
    return Case(id=id, type=type, input=id, expected=None, **fields)


def echo(case: Case, context: str) -> Outcome:
    return Outcome(passed=True, score=1.0, notes=context)


def test_a_context_that_cannot_be_made_fails_only_its_case() -> None:
    @contextmanager
    def flaky(case: Case) -> Iterator[str]:
        if case.id == "a":
            raise ConnectionError("database went away")
        yield "ok"

    results = run([case("a"), case("b")], {"echo": echo}, flaky)
    assert [(r.passed, r.crashed) for r in results] == [(False, True), (True, False)]
    assert "ConnectionError: database went away" in results[0].notes
