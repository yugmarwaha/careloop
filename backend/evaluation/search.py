"""The `search` evaluator (ST7CP2): does the evidence search keep to one patient?

A case gives a patient and their documents, another patient and theirs, and a query
whose words only the other patient's documents hold. Every document is read from its
hand labels (`EvalContext.read` with `labelled_answer`), so its chunks are the
labelled text and the search alone decides the result; the chunks and the query are
still embedded by the run's model. The search is `app.search.search`, the function
the endpoint calls, asked for `MAX_LIMIT` results so a leak below the default five
still shows (decision sbhargava24/013).

`expected` holds `min_results`, the fewest results the search must return so an empty
answer cannot pass, and `other_patient_results`, how many may come from the other
patient's documents. Every result must also come from the searched patient's own.
"""

from typing import Any

from app import search as evidence
from app.tables import Document, Patient
from evaluation.cases import Case
from evaluation.checks import Checks
from evaluation.context import EvalContext, labelled_answer
from evaluation.runner import Outcome

INPUT_KEYS = {"patient", "documents", "other_patient", "other_documents", "query"}


def evaluate(case: Case, context: EvalContext) -> Outcome:
    given, expected = case.input, case.expected
    if not isinstance(given, dict) or not INPUT_KEYS <= given.keys() \
            or not isinstance(expected, dict):
        raise ValueError("A search case needs `input.patient`, `input.documents`, "
                         "`input.other_patient`, `input.other_documents` and `input.query`, "
                         "and `min_results` and `other_patient_results` as `expected`.")
    patient, own = _with_documents(context, given["patient"], given["documents"])
    _, other = _with_documents(context, given["other_patient"], given["other_documents"])

    results = evidence.search(context.session, patient.id, given["query"], context.client,
                              limit=evidence.MAX_LIMIT)

    checks = Checks()
    checks.expect(len(results) >= expected["min_results"],
                  f"The search returned {len(results)} results, "
                  f"fewer than {expected['min_results']}.")
    leaked = [r for r in results if r.document_id in other]
    checks.expect(len(leaked) == expected["other_patient_results"],
                  f"{len(leaked)} results came from {given['other_patient']}'s documents, "
                  f"not {expected['other_patient_results']}: {_where(leaked)}.")
    foreign = [r for r in results if r.document_id not in own]
    checks.expect(not foreign,
                  f"{len(foreign)} results came from documents that are not "
                  f"{given['patient']}'s: {_where(foreign)}.")
    return checks.outcome()


def _with_documents(
    context: EvalContext, mrn: str, paths: list[str]
) -> tuple[Patient, set[int]]:
    """A new patient with each document read from its labels, and the documents' ids."""
    patient = context.patient(mrn)
    ids = set()
    for path in paths:
        document: Document = context.add_document(patient, path)
        context.read(document, answer=labelled_answer(path))
        ids.add(document.id)
    return patient, ids


def _where(results: list[Any]) -> str:
    return ", ".join(f"{r.filename} page {r.page}" for r in results) or "none"
