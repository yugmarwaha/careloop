"""The `validation` evaluator (ST7CP2): do the checks on the model's output hold?

A case gives a document and `input.answer`, what the model is taken to have returned:
an object is sent as its JSON, a string exactly as written (decision sbhargava24/011).
The document is read by the worker's own job step, `worker.run_reading` with
`worker.read_step`, with that answer in place of the model's reading, so the schema check,
`check_fact`, normalization, conflicts, the plain-words failure reason and the rollback
are all the real code. The generic names and embedding still use the run's client.

`expected` names what the reading must leave behind, each key optional:

- `status`: the document's status (`done`, `failed`).
- `failure_reason`: the exact sentence the user sees on a Failed document.
- `facts`: a number of stored facts, or a list of `{name, status, problems}`, each
  matched by name to a stored fact; a stored fact the list does not name fails too.
- `pages`, `chunks`: how many page and chunk rows the reading stored.
"""

import json
from pathlib import Path
from typing import Any

from sqlalchemy import func, select

from app.chunks import DocumentChunkRow
from app.tables import Document, DocumentPageRow, FactRow
from app.worker import read_step, run_reading
from evaluation.cases import Case
from evaluation.checks import Checks
from evaluation.context import EvalContext
from evaluation.runner import Outcome


def evaluate(case: Case, context: EvalContext) -> Outcome:
    given = case.input
    if not isinstance(given, dict) or not {"document", "answer"} <= given.keys() \
            or not isinstance(case.expected, dict):
        raise ValueError("A validation case needs `input.document` and `input.answer`, "
                         "and what the reading must leave as `expected`.")
    answer = given["answer"] if isinstance(given["answer"], str) else json.dumps(given["answer"])
    client = context.client_answering(answer)

    patient = context.patient(Path(given["document"]).parent.name)
    document = context.add_document(patient, given["document"])
    run_reading(context.session, document.id,
                lambda session, doc: read_step(session, doc, client))
    return _compare(case.expected, context, document)


def _compare(expected: dict[str, Any], context: EvalContext, document: Document) -> Outcome:
    session = context.session
    checks = Checks()
    if "status" in expected:
        checks.expect(document.status.value == expected["status"],
                      f"The document ended {document.status.value}, not {expected['status']}.")
    if "failure_reason" in expected:
        checks.expect(document.failure_reason == expected["failure_reason"],
                      f"The document's reason was {document.failure_reason!r}, "
                      f"not {expected['failure_reason']!r}.")

    rows = list(session.scalars(
        select(FactRow).where(FactRow.document_id == document.id).order_by(FactRow.id)))
    wanted = expected.get("facts")
    if isinstance(wanted, int):
        checks.expect(len(rows) == wanted, f"{len(rows)} facts were stored, not {wanted}.")
    elif isinstance(wanted, list):
        _compare_facts(checks, wanted, [row.to_fact() for row in rows])

    for name, table in (("pages", DocumentPageRow), ("chunks", DocumentChunkRow)):
        if name in expected:
            count = session.scalar(
                select(func.count()).select_from(table).where(table.document_id == document.id))
            checks.expect(count == expected[name],
                          f"{count} {name} were stored, not {expected[name]}.")
    return checks.outcome()


def _compare_facts(checks: Checks, wanted: list[dict[str, Any]], stored: list[Any]) -> None:
    by_name = {fact.extracted.name: fact for fact in stored}
    for want in wanted:
        fact = by_name.pop(want["name"], None)
        checks.expect(fact is not None, f"No fact named {want['name']} was stored.")
        if fact is None:
            continue
        checks.expect(fact.status.value == want["status"],
                      f"{want['name']} ended {fact.status.value}, not {want['status']}.")
        checks.expect(fact.problems == want["problems"],
                      f"{want['name']} has the problems {fact.problems}, "
                      f"not {want['problems']}.")
    for name in by_name:
        checks.expect(False, f"{name} was stored but the case does not expect it.")
