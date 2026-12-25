"""Scoring a case as a list of checks: the shape of every scorer that compares named
values instead of counting items (the validation and security cases, decision
sbhargava24/013).

The interface contract: `expect(held, note)` records one check, where `note` says in
plain words what was wrong, and returns `held` so a scorer can skip checks that
depend on it. `outcome()` passes only when every check held; its score is the share
that held, and its notes name each failed check in order. A scorer that ran no check
tested nothing, so that fails too.
"""

from evaluation.runner import Outcome


class Checks:
    def __init__(self) -> None:
        self._held = 0
        self._failures: list[str] = []

    def expect(self, held: bool, note: str) -> bool:
        if held:
            self._held += 1
        else:
            self._failures.append(note)
        return held

    def outcome(self) -> Outcome:
        total = self._held + len(self._failures)
        if not total:
            return Outcome(passed=False, score=0.0, notes="No check ran, so nothing was tested.")
        if not self._failures:
            return Outcome(passed=True, score=1.0, notes=f"All {total} checks held.")
        notes = " ".join([f"{self._held} of {total} checks held.", *self._failures])
        return Outcome(passed=False, score=round(self._held / total, 3), notes=notes)
