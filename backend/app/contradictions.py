"""Conflict rule C5: contradictions the model finds between the document just read and
the patient's other documents, for a clinician to review like C1 to C4.

Rules C1 to C4 (`app.conflicts`) compare fields in code. Some disagreements have no
field to compare: a diagnosis one document gives and another rules out, or an allergy
in one note and "no known allergies" in the next. Only a model can read those, so this
module asks the model, and code checks its answer before anything is stored.

How one document is checked, in `find_contradictions`:

1. **Retrieval.** Each of the document's facts that is not rejected is searched for in
   the patient's other documents with `search.search`, the evidence search's own
   function, so the patient filter (and leaving this document out) stays inside its one
   SQL query. Each query is the fact's name and quote, embedded as a search. The closest
   `PASSAGES_PER_FACT` chunks per fact are kept, at most `MAX_PASSAGES` in all.
2. **Related facts.** The patient's facts, not rejected, on the pages those chunks come
   from. With none, the model is not called.
3. **One call.** `model_client.generate(TASK, Contradictions, untrusted=...)`: the new
   document's facts, the related facts (each a `validation.fact_line`) and each passage
   go in their own marked block, so text in a document or its file name is data, never
   instructions. The model answers pairs of fact ids with a reason.
4. **Checks.** `validation.check_contradiction` drops a pair that names a fact it was
   not given on that side, gives no reason or too long a one, or states a number
   neither fact gives. A pair given twice is kept once.

`add_contradictions` then stores each pair as an open C5 through `conflicts.insert_open`,
the insert every rule uses, with this module's `PROMPT_VERSION`, unless the pair already
has a conflict under any rule: C1 to C3 explain a difference better than the model.

Why two functions. The model call happens before the read step locks the patient
(`conflicts.detect_conflicts`), so a slow call never holds up a review of the patient;
the insert happens after detection, so it sees this reading's C1 to C3. The worker's
read step calls them in that order (`worker.read_step`).

A model or embedding failure is logged and finds nothing: the document still ends Done
with its C1 to C4, as a normalization failure does. Neither function commits. A C5 is
never changed or deleted by code afterwards; the clinician resolves or dismisses it in
`conflict_review`. Change `TASK` and bump `PROMPT_VERSION` with it.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass

from pydantic import BaseModel
from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from app.conflicts import Conflict, ConflictRule, Found, insert_open
from app.facts import FactStatus, FactValues
from app.model_client import ModelClient, ModelError
from app.search import SearchResult, search
from app.tables import Document, FactRow
from app.validation import check_contradiction, fact_line

log = logging.getLogger(__name__)

PROMPT_VERSION = "contradictions-v1"

# How many chunks each fact's search keeps, and how many passages one call gets in all.
# A synthetic page is one chunk, so 12 passages is a few documents' worth of pages:
# enough context, and a bounded prompt however many facts the document has.
PASSAGES_PER_FACT = 3
MAX_PASSAGES = 12

TASK = (
    "Find contradictions in one patient's record. The data holds two blocks of facts, "
    "one JSON object per line, each with a fact_id: the facts of the document just "
    "read, and related facts from the patient's other documents. Numbered passages "
    "follow: text from those other documents near the new facts, for context. Report "
    "each pair of one new fact and one related fact that cannot both be true of this "
    "patient, such as a diagnosis one document gives and another rules out. For each "
    "pair give fact_id (the new document's fact), other_fact_id (the other document's "
    "fact) and reason: one or two plain sentences for the clinician that name both "
    "documents by file name and say what each says. Write a number only where a fact "
    "gives it, in digits, exactly as the fact gives it, and count nothing in words "
    "(write \"both documents\", not \"the two documents\"). Do "
    "not report a different dose, frequency or route of the same drug, an allergy and "
    "a medication of the same drug or class, a drug stopped in one document and listed "
    "in another, or information missing from one fact: other checks find those. Do not "
    "report facts that only differ in wording, or that can both be true, such as a lab "
    "result that changed over time. Never say which document is right. When nothing "
    "contradicts, answer with no pairs."
)


class Contradiction(BaseModel):
    """One pair the model reports. Code checks every field before it is stored."""

    fact_id: int
    other_fact_id: int
    reason: str


class Contradictions(BaseModel):
    """The model's answer for one document. Empty by default, so the fake model's `{}`
    validates and `MODEL_PROVIDER=mock` finds no C5."""

    contradictions: list[Contradiction] = []


@dataclass(frozen=True)
class _Given:
    """A fact as the call shows it: its values in use now and where it was read."""

    id: int
    values: FactValues
    quote: str
    document_id: int
    filename: str
    page: int

    def line(self) -> str:
        return fact_line(self.id, self.values, document=self.filename, page=self.page)


def find_contradictions(session: Session, document: Document, client: ModelClient) -> list[Found]:
    """The checked C5s between `document`'s facts and the patient's other documents,
    each a pair stored smaller id first with the model's reason. Reads only: it locks
    nothing and adds nothing. A `ModelError` from the search or the call is logged and
    gives []."""
    session.flush()  # the reading's facts, so the queries below see them
    patient_id = document.patient_id
    new = _facts(session, patient_id, FactRow.document_id == document.id)
    if not new:
        return []
    try:
        passages = _related_passages(session, document, new, client)
        pages = {(p.document_id, p.page) for p in passages}
        related = [f for f in _facts(session, patient_id, FactRow.document_id != document.id)
                   if (f.document_id, f.page) in pages]
        if not related:
            return []
        answer = client.generate(TASK, Contradictions, untrusted={
            "facts of the new document": "\n".join(f.line() for f in new),
            "related facts from other documents": "\n".join(f.line() for f in related),
            **{f"passage {n}": f"From {p.filename}, page {p.page}:\n{p.text}"
               for n, p in enumerate(passages, start=1)},
        })
    except ModelError as error:
        log.warning("The contradiction check of document %s failed", document.id,
                    exc_info=error)
        return []
    return _checked(answer.contradictions, new, related)


def add_contradictions(session: Session, patient_id: int, found: Sequence[Found]) -> None:
    """Stores each of `found` as an open C5 with this `PROMPT_VERSION`, except a pair
    that already has a conflict under any rule, a decided one included. Call it after
    `detect_conflicts`, in the same transaction, so this reading's C1 to C3 count.
    Adds to the session; never commits."""
    if not found:
        return
    taken = {(a, b) for a, b in session.execute(
        select(Conflict.fact_a_id, Conflict.fact_b_id)
        .where(Conflict.patient_id == patient_id, Conflict.fact_b_id.is_not(None))
    )}
    added = [f for f in found if (f.fact_a_id, f.fact_b_id) not in taken]
    for new in added:
        insert_open(session, patient_id, new, prompt_version=PROMPT_VERSION)
    session.flush()
    log.info("C5 for patient %s: %d found, %d new", patient_id, len(found), len(added))


def _facts(session: Session, patient_id: int, where: ColumnElement[bool]) -> list[_Given]:
    """The patient's facts that are not rejected and match `where`, oldest first."""
    rows = session.execute(
        select(FactRow, Document.filename)
        .join(Document, Document.id == FactRow.document_id)
        .where(FactRow.patient_id == patient_id, FactRow.status != FactStatus.rejected, where)
        .order_by(FactRow.id)
    ).all()
    return [
        _Given(id=row.id, values=fact.current(), quote=fact.extracted.quote,
               document_id=row.document_id, filename=filename, page=fact.extracted.page)
        for row, filename in rows
        for fact in [row.to_fact()]
    ]


def _related_passages(
    session: Session, document: Document, new: Sequence[_Given], client: ModelClient
) -> list[SearchResult]:
    """The chunks of the patient's other documents closest to each new fact, in the
    order first found, each once, at most `MAX_PASSAGES`. One search per distinct
    query. Raises `ModelError` if a query cannot be embedded."""
    queries = dict.fromkeys(f"{f.values.name}: {f.quote}" for f in new)
    passages: dict[tuple[int, int, str], SearchResult] = {}
    for query in queries:
        for result in search(session, document.patient_id, query, client,
                             limit=PASSAGES_PER_FACT, other_than=document.id):
            passages.setdefault((result.document_id, result.page, result.text), result)
            if len(passages) == MAX_PASSAGES:
                return list(passages.values())
    return list(passages.values())


def _checked(
    answers: Sequence[Contradiction], new: Sequence[_Given], related: Sequence[_Given]
) -> list[Found]:
    """The answers that pass `check_contradiction`, one per pair, as C5s. A pair given
    the other way round (the related fact first) is read the right way round."""
    new_by_id = {f.id: f for f in new}
    related_by_id = {f.id: f for f in related}
    kept: dict[tuple[int, int], Found] = {}
    dropped = 0
    for answer in answers:
        fact_id, other_id = answer.fact_id, answer.other_fact_id
        if fact_id in related_by_id and other_id in new_by_id:
            fact_id, other_id = other_id, fact_id
        fact, other = new_by_id.get(fact_id), related_by_id.get(other_id)
        problem = check_contradiction(answer.reason, fact.values if fact else None,
                                      other.values if other else None)
        pair = (min(fact_id, other_id), max(fact_id, other_id))
        if problem is not None or pair in kept:
            dropped += 1
            log.info("Dropped a contradiction between facts %s and %s: %s",
                     fact_id, other_id, problem or "given twice")
            continue
        kept[pair] = Found(ConflictRule.c5, *pair, (answer.reason.strip(),))
    if dropped:
        log.info("Kept %d of %d contradictions", len(kept), len(answers))
    return list(kept.values())
