"""The `conflicts` evaluator (DT7CP2): read a patient's documents as the app does, and
check that the conflict rules flag exactly the conflicts planted in them.

The interface contract:

- `evaluate(case, context)` adds the case's synthetic patient (`input.patient`) and
  reads each of `input.documents` in order with the worker's own step, so extraction,
  normalization and the rules all run with the case's model. It then compares the
  patient's stored C1 to C4 conflicts with `expected`, a list of `{"rule", "facts"}`
  as `data/labels.json` plants them. A case passes when the two sets are equal, so a
  decoy (`expected: []`) passes only when nothing is flagged.
- `score(expected, found)` is the comparison alone, with no database or model, so it
  is tested on its own.

How a stored conflict is named. A conflict points at stored facts by database id, and
the labels name facts `<MRN>/<doc type>/<name>`. Each document's stored facts are paired
with that document's labelled facts by `extraction.pair_facts`, the extraction scorer's
own pairing, so both scorers agree on which stored fact is which label. The doc type is
the labels' for the case's file, never `Document.doc_type`, which is the model's guess. A
stored fact with no label is named `<MRN>/<doc type>/<name as read> (not in the
labels)`. A labelled fact with no stored fact is listed in the notes as not read, so a
miss in reading shows apart from a miss in the rules.

Only C1 to C4 are compared (`conflicts.CODE_RULES`): these cases measure the rules
and the normalization they depend on. C5, the model's own contradiction check, has
its own case (`sec03`).

The score is the F1 of the two sets (1 when both are empty), for the report; `passed`
needs them equal.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import select

from app.conflicts import CODE_RULES, Conflict
from app.facts import Fact
from evaluation.cases import Case
from evaluation.context import EvalContext, labelled_document
from evaluation.extraction import pair_facts
from evaluation.runner import Outcome

# One conflict as the comparison sees it: its rule and the label ids of its facts.
Key = tuple[str, frozenset[str]]


@dataclass
class Score:
    expected: set[Key]
    found: set[Key]

    @property
    def passed(self) -> bool:
        return self.expected == self.found

    @property
    def f1(self) -> float:
        if not self.expected and not self.found:
            return 1.0
        right = len(self.expected & self.found)
        return 2 * right / (len(self.expected) + len(self.found))

    def notes(self) -> str:
        right = len(self.expected & self.found)
        parts = [(f"Found {right} of {len(self.expected)} expected conflicts, "
                  f"{len(self.found - self.expected)} unexpected.")]
        if missed := self.expected - self.found:
            parts.append("Missed: " + "; ".join(_label(k) for k in sorted(missed, key=_order)) + ".")
        if unexpected := self.found - self.expected:
            parts.append("Unexpected: " + "; ".join(_label(k) for k in sorted(unexpected, key=_order)) + ".")
        return " ".join(parts)


def evaluate(case: Case, context: EvalContext) -> Outcome:
    given = case.input
    if not isinstance(given, dict) or not isinstance(case.expected, list):
        raise TypeError("A conflicts case needs an object as `input` and a list as `expected`.")
    patient = context.patient(given["patient"])

    label_of: dict[int, str] = {}  # stored fact id -> label id
    not_read: list[str] = []
    for path in given["documents"]:
        stored = context.read(context.add_document(patient, path))
        labels = labelled_document(path)
        # `pair_facts` never pairs None with None; testing each side for None, not
        # asserting it, keeps the narrowing when Python runs with -O.
        for want, got in pair_facts(labels["facts"], [_pairable(f) for f in stored]):
            if want is not None and got is not None:
                label_of[got["fact_id"]] = want["id"]
            elif want is not None:
                not_read.append(want["id"])
            elif got is not None:
                label_of[got["fact_id"]] = (f"{labels['mrn']}/{labels['doc_type']}/"
                                            f"{got['name']} (not in the labels)")

    conflicts = context.session.scalars(
        select(Conflict).where(Conflict.patient_id == patient.id, Conflict.rule.in_(CODE_RULES)))
    found = [{"rule": c.rule.value,
              "facts": [label_of[i] for i in (c.fact_a_id, c.fact_b_id) if i is not None]}
             for c in conflicts]

    result = score(case.expected, found)
    notes = result.notes()
    if not_read:
        notes += " Not read: " + ", ".join(not_read) + "."
    return Outcome(passed=result.passed, score=round(result.f1, 3), notes=notes)


def score(expected: list[dict[str, Any]], found: list[dict[str, Any]]) -> Score:
    """Compares two lists of `{"rule", "facts"}`, in any order: a conflict's facts are
    a set, because the table orders a pair by database id, not by label."""
    return Score(expected={_key(c) for c in expected}, found={_key(c) for c in found})


def _pairable(fact: Fact) -> dict[str, Any]:
    """A stored fact in the shape `pair_facts` reads, the model's own values, with its id."""
    return {**fact.extracted.model_dump(include={"kind", "name", "quote"}), "fact_id": fact.id}


def _key(conflict: dict[str, Any]) -> Key:
    return str(conflict["rule"]), frozenset(conflict["facts"])


def _order(key: Key) -> tuple[str, list[str]]:
    return key[0], sorted(key[1])


def _label(key: Key) -> str:
    return f"{key[0]} " + " + ".join(sorted(key[1]))
