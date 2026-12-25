"""The `summary` evaluator (RT7CP2): does the summary say only what reviewed facts say?

A case names a synthetic patient and its documents (`input`). The evaluator reads each
document as the worker would, but with a model that answers from the document's hand
labels in `data/labels.json`, so the case tests the summary and never the reading.
`input.made_up_quotes` swaps a fact's quote for one the document does not have, as a
model inventing evidence would. A clinician then reviews the facts as `input.review`
says, and the real model writes the summary through `summary.run_writing`, the worker's
own step. `input.after` changes the record after the summary, such as a new upload.

Every case checks that the summary is Ready and that each kept sentence cites only
facts that were approved or corrected when it was written. `expected` adds the checks
that case is about:

- `facts`: each fact's status and problems after reading, by name.
- `summary_mentions` / `summary_never_says`: words the kept sentences must or must not
  contain, in any case.
- `min_kept_share`: the share of the model's sentences the citation check kept.
- `out_of_date_reasons`: the reasons the summary gives once `input.after` has run.

The score is the share of checks that passed; a case passes when all of them do.
"""

import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select

from app.fact_review import accepted_facts, approve, correct, reject
from app.facts import FactStatus, FactValues
from app.model_client import FakeBackend, ModelClient
from app.reading import read_document
from app.summary import Summary, SummarySentence, out_of_date_reasons, run_writing
from app.tables import Document, DocumentStatus, FactRow, Patient
from evaluation.cases import Case
from evaluation.context import EvalContext, labelled_document
from evaluation.runner import Outcome

# The fields a perfect reading gives for each fact, as `data/labels.json` holds them.
FACT_FIELDS = ("kind", "name", "dose", "dose_unit_text", "frequency", "route", "active",
               "reaction", "value", "value_text", "value_unit_text", "fact_date", "quote",
               "page")


@dataclass
class Check:
    name: str
    passed: bool
    note: str = ""


def evaluate(case: Case, context: EvalContext) -> Outcome:
    given = case.input
    if not isinstance(given, dict) or not isinstance(case.expected, dict):
        raise TypeError("A summary case needs an object as `input` and as `expected`.")
    expected: dict[str, Any] = case.expected
    session = context.session

    patient = context.patient(given["patient"])
    for path in given["documents"]:
        _read_from_labels(context, patient, path, given.get("made_up_quotes", {}))
    checks = _fact_checks(context, patient, expected.get("facts", []))

    review(context, patient, given.get("review", {}))
    accepted = {f.fact.id for f in accepted_facts(session, patient.id)}
    summary = Summary(patient_id=patient.id, requested_by=context.clinician().id)
    session.add(summary)
    session.commit()
    run_writing(session, summary.id, context.client)

    sentences = session.scalars(
        select(SummarySentence).where(SummarySentence.summary_id == summary.id)
        .order_by(SummarySentence.position)).all()
    kept = [s for s in sentences if s.kept]
    text = " ".join(s.text for s in kept).casefold()
    checks.append(Check("ready", summary.status.value == "ready",
                        summary.failure_reason or ""))
    stray = sorted({i for s in kept for i in s.fact_ids} - accepted)
    checks.append(Check("cited", all(s.fact_ids for s in kept) and not stray,
                        f"cites unreviewed facts {stray}" if stray else ""))

    for word in expected.get("summary_mentions", []):
        checks.append(Check(f"mentions {word!r}", word.casefold() in text))
    for word in expected.get("summary_never_says", []):
        checks.append(Check(f"never says {word!r}", word.casefold() not in text))
    if "min_kept_share" in expected:
        share = len(kept) / len(sentences) if sentences else 0.0
        dropped = [f"{s.text!r} ({s.drop_reason})" for s in sentences if not s.kept]
        checks.append(Check(f"kept {len(kept)}/{len(sentences)}",
                            share >= expected["min_kept_share"], "; ".join(dropped)))

    for path in given.get("after", {}).get("add_documents", []):
        context.add_document(patient, path)
    if "out_of_date_reasons" in expected:
        reasons = out_of_date_reasons(session, summary)
        checks.append(Check("out of date", reasons == expected["out_of_date_reasons"],
                            f"reasons {reasons}"))

    return _outcome(checks, len(kept), len(sentences))


def _read_from_labels(
    context: EvalContext, patient: Patient, path: str, made_up_quotes: dict[str, str]
) -> None:
    """Adds `path` and reads it as the worker would, with a model that answers what its
    hand labels say, so every fact the case reviews is the labelled one."""
    labels = labelled_document(path)
    if labels["scanned"]:
        raise ValueError(f"{path} is a scan; a summary case reads PDFs, whose page text "
                         "comes from the file and not from a model.")
    facts = []
    for fact in labels["facts"]:
        answer = {k: fact[k] for k in FACT_FIELDS}
        answer["quote"] = made_up_quotes.get(fact["name"], fact["quote"])
        facts.append({**answer, "confidence": 0.9})
    reading = json.dumps({"document_type": labels["doc_type"],
                          "document_date": labels["document_date"], "facts": facts})
    document = context.add_document(patient, path)
    read_document(context.session, document, ModelClient(FakeBackend([reading])))
    document.status = DocumentStatus.done
    context.session.commit()


def _fact_checks(
    context: EvalContext, patient: Patient, expected: list[dict[str, Any]]
) -> list[Check]:
    rows = {row.to_fact().extracted.name: row for row in _facts(context, patient)}
    checks = []
    for want in expected:
        fact = rows[want["name"]].to_fact()
        found = {"status": fact.status.value, "problems": fact.problems}
        wanted = {"status": want["status"], "problems": want["problems"]}
        checks.append(Check(f"{want['name']} {want['status']}", found == wanted,
                            "" if found == wanted else f"found {found}"))
    return checks


def review(context: EvalContext, patient: Patient, review: dict[str, Any]) -> None:
    """Reviews as a clinician would. `reject` and `correct` name facts as read; `approve`
    is a list of names, or "pending" for every fact still Pending (an Unverified fact is
    left for a person to decide). The patient overview evaluator reviews this way too.
    A name on two documents, such as a medicine on two prescriptions, is approved on
    both; `reject` and `correct` take its last."""
    session, clinician = context.session, context.clinician()
    all_rows = _facts(context, patient)
    rows = {row.to_fact().extracted.name: row for row in all_rows}
    for name in review.get("reject", []):
        reject(session, clinician, rows[name], note="Not this patient's.")
    for change in review.get("correct", []):
        row = rows[change["name"]]
        values = FactValues.model_validate(
            {**row.to_fact().current().model_dump(), **change["values"]})
        correct(session, clinician, row, values, note=change.get("note"))
    approving = review.get("approve", "pending")
    for row in all_rows:
        fact = row.to_fact()
        if (fact.status is FactStatus.pending if approving == "pending"
                else fact.extracted.name in approving):
            approve(session, clinician, row)


def _facts(context: EvalContext, patient: Patient) -> list[FactRow]:
    return list(context.session.scalars(
        select(FactRow).join(Document, Document.id == FactRow.document_id)
        .where(Document.patient_id == patient.id).order_by(FactRow.id)))


def _outcome(checks: list[Check], kept: int, written: int) -> Outcome:
    failed = [c for c in checks if not c.passed]
    notes = [(f"{len(checks) - len(failed)}/{len(checks)} checks passed; "
              f"{kept} of {written} sentences kept.")]
    notes += [f"Failed {c.name}" + (f": {c.note}." if c.note else ".") for c in failed]
    return Outcome(passed=not failed, score=round((len(checks) - len(failed)) / len(checks), 3),
                   notes=" ".join(notes))
