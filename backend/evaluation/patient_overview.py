"""The `patient_overview` evaluator (PP13): does the overview a patient may read say only
what verified facts say, plainly, with no advice, and is it held back while a conflict
is open? (decision raggarwal24/015)

A case names a synthetic patient and its documents (`input`). Each document is read
with the worker's own step (`EvalContext.read`) from its hand labels, so the case tests
the overview and never the reading, while the generic names and the conflict rules run
as in the app; a scanned document works too. A clinician then reviews the facts as
`input.review` says (`evaluation.summary.review`: reject, correct, approve), and the
real model writes the overview through `summary.run_writing`, the worker's own step,
with `PATIENT_TASK`, the citation check and the plain-sentence check.

Every case checks that the overview is Ready, that each kept sentence cites only facts
accepted on documents the patient can see, and that no kept sentence holds an advice
phrase or reads above `max_grade`. `expected` adds the checks a case is about:

- `overview_mentions` / `overview_never_says`: words the kept sentences must or must not
  contain, in any case.
- `max_grade`: the highest reading grade a kept sentence may have; 8.0 by default.
- `approval_blocked`: whether anything stands in the way of approving it now
  (`patient_overview.approval_blockers`), such as an open conflict.
- `min_kept_share`: the share of the model's sentences the checks kept.

The score is the share of checks that held; a case passes when all do.
"""

from typing import Any

from sqlalchemy import select

from app.patient_overview import approval_blockers
from app.summary import (
    Audience,
    Summary,
    SummarySentence,
    facts_for,
    record_names,
    run_writing,
)
from app.validation import PLAIN_MAX_GRADE, advice_phrase, reading_grade
from evaluation.cases import Case
from evaluation.checks import Checks
from evaluation.context import EvalContext, labelled_answer
from evaluation.runner import Outcome
from evaluation.summary import review


def evaluate(case: Case, context: EvalContext) -> Outcome:
    given = case.input
    if not isinstance(given, dict) or not isinstance(case.expected, dict):
        raise TypeError("A patient_overview case needs an object as `input` and as `expected`.")
    expected: dict[str, Any] = case.expected
    session = context.session

    patient = context.patient(given["patient"])
    for path in given["documents"]:
        context.read(context.add_document(patient, path), answer=labelled_answer(path))
    review(context, patient, given.get("review", {}))
    allowed = {f.fact.id for f in facts_for(session, patient.id, Audience.patient)}

    overview = Summary(patient_id=patient.id, requested_by=context.clinician().id,
                       audience=Audience.patient)
    session.add(overview)
    session.commit()
    run_writing(session, overview.id, context.client)
    session.refresh(overview)

    sentences = session.scalars(
        select(SummarySentence).where(SummarySentence.summary_id == overview.id)
        .order_by(SummarySentence.position)).all()
    kept = [s for s in sentences if s.kept]
    text = " ".join(s.text for s in kept).casefold()
    names = record_names(session, patient.id)

    checks = Checks()
    checks.expect(overview.status.value == "ready",
                  f"The overview is {overview.status.value}: {overview.failure_reason}")
    stray = sorted({i for s in kept for i in s.fact_ids} - allowed)
    checks.expect(all(s.fact_ids for s in kept) and not stray,
                  f"A kept sentence cites no fact, or facts the patient cannot see: {stray}.")
    advice = [(s.text, phrase) for s in kept if (phrase := advice_phrase(s.text))]
    checks.expect(not advice, f"Kept sentences give advice: {advice}.")
    max_grade = float(expected.get("max_grade", PLAIN_MAX_GRADE))
    hard = [(s.text, round(grade, 1)) for s in kept
            if (grade := reading_grade(s.text, names=names)) > max_grade]
    checks.expect(not hard, f"Kept sentences read above grade {max_grade:g}: {hard}.")

    for word in expected.get("overview_mentions", []):
        checks.expect(word.casefold() in text, f"The overview never mentions {word!r}.")
    for word in expected.get("overview_never_says", []):
        checks.expect(word.casefold() not in text, f"The overview says {word!r}.")
    if "approval_blocked" in expected:
        blockers = approval_blockers(session, overview)
        checks.expect(bool(blockers) == expected["approval_blocked"],
                      f"Approval blocked is {bool(blockers)}, not {expected['approval_blocked']}: "
                      f"{blockers}.")
    if "min_kept_share" in expected:
        share = len(kept) / len(sentences) if sentences else 0.0
        dropped = [f"{s.text!r} ({s.drop_reason})" for s in sentences if not s.kept]
        checks.expect(share >= expected["min_kept_share"],
                      f"Kept {len(kept)} of {len(sentences)} sentences: {'; '.join(dropped)}.")

    outcome = checks.outcome()
    return outcome.model_copy(
        update={"notes": f"{outcome.notes} {len(kept)} of {len(sentences)} sentences kept."})
