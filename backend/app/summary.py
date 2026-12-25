"""The patient summary: built by the model from approved and corrected facts only, with
the facts each sentence states, and checked before anyone sees it.

A summary is one attempt at generating: Generating, then Ready or Failed. Every
sentence the model wrote is kept in `summary_sentences`, with the ids of the facts it
cites and whether the citation check kept it, so a dropped sentence can be inspected
(the evaluation reads them) but is never shown.

A summary records what it was built from: the newest document of the patient
(`last_document_id`) and a fingerprint of the facts it used (`facts_hash`). It is out
of date when either has changed since, which a reader works out on each request, so
no other module has to remember to mark it. `summary_status` folds that, and the newest
attempt, into the one word the patient list shows.

Writing runs in the RQ worker (`write_summary_job`), not in the request, because a
model call can take a minute and is retried. The model gets the approved and corrected
facts as data in an `untrusted` block, never the clinicians' notes, and answers with
sentences and the ids of the facts each one states. `validation.check_sentence`, the
citation check, then keeps or drops each sentence. A summary with no kept sentence
fails. Every failure ends as Failed with a reason in plain words, and the last Ready
summary stays as it was. That includes a job that never ends: a worker killed mid-job
or a job lost from Redis calls no callback, so the next read of the patient's summary
fails any attempt still Generating past the job timeout (`fail_lost_attempts`).

The endpoints: `POST /patients/{patient_id}/summaries` (assigned clinicians) asks for
a new summary and answers 202 at once; `GET /patients/{patient_id}/summary` (assigned
staff) answers with the latest Ready summary, its citations and whether it is out of
date, and the newer attempt still Generating or Failed, if there is one.
"""

import hashlib
import json
import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from redis.exceptions import RedisError
from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    case,
    func,
    select,
    text,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.audit import AuditAction, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.config import get_settings
from app.database import Base, DbSession, created_at_column, enum_column, get_engine
from app.documents import visible_documents
from app.fact_review import AcceptedFact, accepted_facts, current_values
from app.model_client import (
    ModelClient,
    ModelError,
    ModelUnavailableError,
    get_model_client,
)
from app.normalization import known_drug_names
from app.queue import JOB_TIMEOUT_SECONDS, enqueue_summary
from app.tables import Document, FactRow, JsonB, Patient
from app.users import Role, User
from app.validation import check_plain_sentence, check_sentence, fact_line

log = logging.getLogger(__name__)


class Audience(StrEnum):
    """Who a summary is written for. A clinician summary is the Summary tab's; a
    patient overview is a few plain sentences a clinician approves for the patient
    portal (decision raggarwal24/015). Both share this table, the worker job, the
    states, the lost-job handling and the out-of-date logic; only the facts, the task
    and the checks depend on the audience."""

    clinician = "clinician"
    patient = "patient"


class SummaryStatus(StrEnum):
    generating = "generating"  # queued or being written by the worker
    ready = "ready"
    failed = "failed"  # failure_reason says why, in plain words


# At most one attempt per patient and audience is Generating, so a clinician summary
# and a patient overview can be written at once. `generate_summary` checks first, for
# a plain 409, but two requests at once can both pass that check; this index lets only
# one of them insert (decision raggarwal24/014).
_GENERATING = text("status = 'generating'")


class Summary(Base):
    __tablename__ = "summaries"
    __table_args__ = (
        Index("uq_summaries_one_generating", "patient_id", "audience", unique=True,
              postgresql_where=_GENERATING, sqlite_where=_GENERATING),
    )

    id: Mapped[int] = mapped_column(primary_key=True)  # also the order of attempts
    patient_id: Mapped[int] = mapped_column(ForeignKey(Patient.id), index=True)
    status: Mapped[SummaryStatus] = mapped_column(
        enum_column(SummaryStatus), default=SummaryStatus.generating
    )
    failure_reason: Mapped[str | None] = mapped_column(Text)
    requested_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    created_at: Mapped[datetime] = created_at_column()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set when the worker starts writing, for the evaluation's comparisons.
    model_name: Mapped[str | None] = mapped_column(String(64))
    prompt_version: Mapped[str | None] = mapped_column(String(32))
    # What the summary was built from, to tell when it is out of date.
    last_document_id: Mapped[int | None] = mapped_column(Integer)
    facts_hash: Mapped[str | None] = mapped_column(String(64))  # hex SHA-256
    audience: Mapped[Audience] = mapped_column(
        enum_column(Audience), default=Audience.clinician,
        server_default=Audience.clinician.value,
    )
    # A patient overview reaches the portal only once a clinician approves it, and
    # only while it is still current (`patient_overview.portal_overview`). A clinician
    # summary is never approved.
    approved_by: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SummarySentence(Base):
    """One sentence the model wrote, in order, kept or dropped by the citation check."""

    __tablename__ = "summary_sentences"
    __table_args__ = (UniqueConstraint("summary_id", "position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    summary_id: Mapped[int] = mapped_column(ForeignKey(Summary.id))
    position: Mapped[int] = mapped_column(Integer)  # 0, 1, 2, ... in the model's order
    text: Mapped[str] = mapped_column(Text)
    # The ids of the facts the sentence states. JSON, not a join table: the list is
    # read and written whole, and the facts it names are approved or corrected ones,
    # which are never deleted.
    fact_ids: Mapped[list[int]] = mapped_column(JsonB)
    kept: Mapped[bool] = mapped_column(Boolean)
    drop_reason: Mapped[str | None] = mapped_column(Text)  # set when kept is False



# --- what a summary is built from ---------------------------------------------------

# A summary is built from the patient's accepted facts (`fact_review.accepted_facts`):
# the ones a clinician approved or corrected. The timeline shows the same facts. A
# patient overview leaves out those on documents hidden from the portal.


def facts_for(db: Session, patient_id: int, audience: Audience) -> list[AcceptedFact]:
    """The facts a summary for `audience` is built from, and the one place that picks
    them: the accepted facts, and for a patient overview only those on
    `documents.visible_documents`, so a hidden document never reaches the patient
    through the overview. `write_summary` and `out_of_date_reasons` both call it, so
    hiding or showing a document makes an overview out of date."""
    facts = accepted_facts(db, patient_id)
    if audience is Audience.clinician:
        return facts
    visible = set(db.scalars(visible_documents(patient_id).with_only_columns(Document.id)))
    return [f for f in facts if f.document_id in visible]


def facts_hash(facts: Sequence[AcceptedFact]) -> str:
    """A fingerprint of the facts a summary uses: which ones, and what each says now.
    Any review that changes a fact's status or values changes it."""
    snapshot = sorted(
        (f.fact.id or 0, current_values(f.fact).model_dump(mode="json")) for f in facts
    )
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def record_names(db: Session, patient_id: int) -> set[str]:
    """Every name a summary sentence could take from somewhere other than the facts it
    cites: each of the patient's facts, whatever its status (as read, as corrected, and
    its generic name), and every drug name CareLoop has normalized. The citation check
    drops a sentence that names one of them without citing it."""
    names = known_drug_names(db)
    for row in db.scalars(select(FactRow).where(FactRow.patient_id == patient_id)):
        fact = row.to_fact()
        names.update(name for name in (fact.extracted.name, current_values(fact).name,
                                       fact.normalized_name) if name)
    return names


def newest_document_id(db: Session, patient_id: int) -> int | None:
    return db.scalar(select(func.max(Document.id)).where(Document.patient_id == patient_id))


# --- writing --------------------------------------------------------------------------

PROMPT_VERSION = "summary-v3"

TASK = (
    "Write a short summary of one patient's record for their clinician, using only "
    "the approved facts in the data block. Each fact is one JSON object with a "
    "fact_id. Answer with the summary's sentences in reading order. For each "
    "sentence, list in fact_ids the fact_id of every fact the sentence states. Every "
    "sentence must state at least one fact, and name each fact it states by its name "
    "in the data. Do not add anything the facts do not say:"
    " no diagnoses, causes, advice, doses, dates or numbers of your own. When two "
    "facts disagree, state both and do not choose between them. Write every number in"
    " digits, as the facts give it: 75 mg, never seventy-five milligrams. Cover "
    "medications, then allergies, then diagnoses, then lab results. Write plain "
    "sentences, without fact ids, lists or headings, and use at most 15 sentences."
)


# The patient overview's own task (decision raggarwal24/015). Change it and bump
# PATIENT_PROMPT_VERSION. Its sentences pass `check_sentence` and then
# `check_plain_sentence`; the task asks for what those checks keep, so fewer are
# dropped. It leaves out how often and how a medicine is taken: "BID" gives the citation
# check no number 2, and the portal lists both in plain words from code beside each
# medicine. It never states what the records lack, because empty is not "none"
# (decision sbhargava24/028). See decision sbhargava24/037.
PATIENT_PROMPT_VERSION = "patient-overview-v1"

PATIENT_TASK = (
    "Write a short overview of one patient's records, to the patient, using only the "
    "approved facts in the data block. Each fact is one JSON object with a fact_id. "
    "Answer with the overview's sentences in reading order. For each sentence, list in "
    "fact_ids the fact_id of every fact the sentence states. Every sentence must state "
    "at least one fact, and name each fact it states exactly as the data names it. "
    "Write at most 8 sentences of at most 15 words each, in words a 12-year-old knows, "
    "and speak to the patient as you and your, as in: Your records list metformin "
    "500 mg. Write every number in digits, as the facts give it. Leave out how often "
    "and how a medicine is taken. Say only what the facts list, never that something "
    "is missing or that the patient has none of something. Do not say what a medicine "
    "is for, what a result means, or what caused anything, and do not tell the "
    "patient what to do: no advice and no instructions. Write plain sentences, "
    "without fact ids, lists or headings."
)


class DraftSentence(BaseModel):
    text: str
    fact_ids: list[int] = []


class SummaryDraft(BaseModel):
    """The model's answer. Every field has a default, so the mock client's `{}` is valid:
    a summary with no sentences, which then fails as uncheckable."""

    sentences: list[DraftSentence] = []


def _facts_block(facts: Sequence[AcceptedFact]) -> str:
    """The facts as the model sees them: one `validation.fact_line` per fact, with its
    document's name and date. Never the notes, which are free text that a person wrote
    and the summary does not need."""
    return "\n".join(
        fact_line(
            f.fact.id, current_values(f.fact), document=f.document_filename,
            document_date=f.document_date.isoformat() if f.document_date else None,
        )
        for f in facts
    )


class SummaryFailed(Exception):
    """A summary that cannot be written; `str(error)` is the plain-words reason."""


# What each audience's attempt is called in its failure, and what to do next: the
# Summary tab's button is Generate, the Patient overview tab's is Make patient overview.
_NOUN = {Audience.clinician: "summary", Audience.patient: "overview"}
_AFTER_FAILURE = {
    Audience.clinician: "The last summary is unchanged. Try Generate again.",
    Audience.patient: "The last overview is unchanged. Make a new one to try again.",
}


def write_summary(db: Session, summary: Summary, client: ModelClient) -> None:
    """Writes `summary` from the patient's facts now and stores its sentences. Raises
    `SummaryFailed` or `ModelError`; it never commits, so the caller decides."""
    facts = facts_for(db, summary.patient_id, summary.audience)
    summary.last_document_id = newest_document_id(db, summary.patient_id)
    summary.facts_hash = facts_hash(facts)
    summary.model_name = get_settings().model_name
    patient = summary.audience is Audience.patient
    summary.prompt_version = PATIENT_PROMPT_VERSION if patient else PROMPT_VERSION
    if not facts:
        raise SummaryFailed("There are no approved or corrected facts to summarize yet.")

    block = {"Approved facts": _facts_block(facts)}
    # One call per audience, each naming its own task constant, so the injection-path
    # test can see every task that reaches the model.
    if patient:
        draft = client.generate(PATIENT_TASK, SummaryDraft, untrusted=block)
    else:
        draft = client.generate(TASK, SummaryDraft, untrusted=block)

    by_id = {f.fact.id: current_values(f.fact) for f in facts if f.fact.id is not None}
    # The other names a fact goes by: as the model read it, before any correction, and
    # its generic name. A sentence may name a fact by any of them.
    aliases = {f.fact.id: (f.fact.extracted.name, f.fact.normalized_name)
               for f in facts if f.fact.id is not None}
    record = record_names(db, summary.patient_id)
    kept = 0
    for position, sentence in enumerate(draft.sentences):
        fact_ids = list(dict.fromkeys(sentence.fact_ids))  # no repeats, order kept
        reason = check_sentence(sentence.text, fact_ids, by_id, aliases=aliases,
                                record_names=record)
        if reason is None and patient:
            reason = check_plain_sentence(sentence.text, names=record)
        kept += reason is None
        db.add(SummarySentence(summary_id=summary.id, position=position,
                               text=sentence.text.strip(), fact_ids=fact_ids,
                               kept=reason is None, drop_reason=reason))
    if not kept:
        raise SummaryFailed(
            "None of the AI's sentences could be traced to an approved fact, so none "
            "is shown."
        )


def failure_reason(error: Exception, audience: Audience = Audience.clinician) -> str:
    """The sentence a clinician sees on a Failed summary or overview: what went wrong,
    in plain words, and that the last one is kept. No codes or internal error text."""
    if isinstance(error, SummaryFailed):
        what = str(error)
    elif isinstance(error, ModelUnavailableError):
        what = "The AI service did not respond after 3 attempts."
    elif isinstance(error, ModelError):
        what = "The AI service gave an answer CareLoop could not use."
    else:
        what = "CareLoop had a problem while writing it."
    return f"The {_NOUN[audience]} could not be made. {what} {_AFTER_FAILURE[audience]}"


def run_writing(db: Session, summary_id: int, client: ModelClient) -> None:
    """Writes one Generating summary and ends it as Ready or Failed. A summary in any
    other state is left alone, so a second job for it does nothing."""
    summary = db.get(Summary, summary_id)
    if summary is None or summary.status is not SummaryStatus.generating:
        log.info("Skipping summary %s: not generating", summary_id)
        return
    try:
        write_summary(db, summary, client)
    except Exception as error:  # every failure must end as Failed, so catch them all
        log.warning("Writing summary %s failed", summary_id, exc_info=error)
        if not isinstance(error, SummaryFailed):
            # Drop anything half-written. An uncheckable answer (SummaryFailed) keeps
            # its sentences, so the evaluation can see what the citation check refused.
            db.rollback()
        summary.status = SummaryStatus.failed
        summary.failure_reason = failure_reason(error, summary.audience)
    else:
        summary.status = SummaryStatus.ready
        # A reader may have failed it as lost while it ran (`fail_lost_attempts`); the
        # summary it wrote is real, so it is Ready, with no reason left from that.
        summary.failure_reason = None
    summary.finished_at = datetime.now(UTC)
    db.commit()


def write_summary_job(summary_id: int) -> None:
    """The RQ job. Opens its own session, because it runs outside any request."""
    with Session(get_engine(), expire_on_commit=False) as db:
        run_writing(db, summary_id, get_model_client())


def mark_failed_if_stuck(job: object, connection: object, *exc_info: object) -> None:
    """RQ calls this when the job itself crashed, so the summary does not stay
    Generating forever."""
    summary_id = job.args[0]  # type: ignore[attr-defined]
    with Session(get_engine()) as db:
        summary = db.get(Summary, summary_id)
        if summary is not None and summary.status is SummaryStatus.generating:
            summary.status = SummaryStatus.failed
            summary.failure_reason = failure_reason(RuntimeError(), summary.audience)
            summary.finished_at = datetime.now(UTC)
            db.commit()


_NOT_FINISHED = f"It was still not written after {JOB_TIMEOUT_SECONDS // 60} minutes."


def fail_lost_attempts(db: Session, patient_id: int) -> None:
    """Fails the patient's attempts still Generating past the job timeout, counted from
    the request, and commits if there were any.

    RQ calls `mark_failed_if_stuck` only when the job itself fails. A worker killed
    mid-job (out of memory, a container or VM restart) or a job lost from Redis calls
    nothing, and the attempt would read as Generating forever: the Summary tab would
    keep polling with Generate disabled. Every read goes through `newest_attempts`, so
    failing them there needs no timer and no other module (decision raggarwal24/012).
    One UPDATE, so two reads at once fail an attempt once. A worker still writing it
    marks it Ready when done; one that starts it later skips it (`run_writing`)."""
    lost = db.execute(
        update(Summary)
        .where(
            Summary.patient_id == patient_id,
            Summary.status == SummaryStatus.generating,
            Summary.created_at < datetime.now(UTC) - timedelta(seconds=JOB_TIMEOUT_SECONDS),
        )
        .values(
            status=SummaryStatus.failed,
            # One UPDATE fails both audiences' lost attempts, each in its own words.
            failure_reason=case(
                (Summary.audience == Audience.patient,
                 failure_reason(SummaryFailed(_NOT_FINISHED), Audience.patient)),
                else_=failure_reason(SummaryFailed(_NOT_FINISHED), Audience.clinician),
            ),
            finished_at=datetime.now(UTC),
        )
        .returning(Summary.id)
        .execution_options(synchronize_session="fetch")
    ).all()
    if lost:
        db.commit()


# --- reading --------------------------------------------------------------------------


# A patient's summary in one word, for the patient list (`patients.PatientOut`). Not
# `SummaryStatus`, which is one attempt's: this folds the newest attempt and the newest
# Ready summary together.
SummaryState = Literal["none", "generating", "ready", "out_of_date", "failed"]


def newest_attempts(
    db: Session, patient_id: int, audience: Audience = Audience.clinician
) -> tuple[Summary | None, Summary | None]:
    """The patient's newest attempt for `audience` and their newest Ready one. They are
    the same object when the newest attempt is Ready, and either is None when there is
    none. An attempt whose job was lost, for either audience, is Failed by then
    (`fail_lost_attempts`)."""
    fail_lost_attempts(db, patient_id)
    mine = select(Summary).where(Summary.patient_id == patient_id,
                                 Summary.audience == audience)
    latest = db.scalar(mine.order_by(Summary.id.desc()))
    ready = db.scalar(
        mine.where(Summary.status == SummaryStatus.ready).order_by(Summary.id.desc())
    )
    return latest, ready


def summary_status(db: Session, patient_id: int) -> SummaryState:
    """`generating` while the newest attempt is being written; otherwise the newest
    Ready summary's `ready` or `out_of_date`, even after a newer attempt failed, since
    that summary is still the one the Summary tab shows; `failed` when no attempt was
    ever Ready; `none` before the first attempt (decision `dgupta57/026`)."""
    latest, ready = newest_attempts(db, patient_id, Audience.clinician)
    if latest is None:
        return "none"
    if latest.status is SummaryStatus.generating:
        return "generating"
    if ready is None:
        return "failed"
    return "out_of_date" if out_of_date_reasons(db, ready) else "ready"


def out_of_date_reasons(db: Session, summary: Summary) -> list[str]:
    """Why a Ready summary or overview no longer matches the record, in plain words;
    [] when it still does."""
    reasons = []
    patient = summary.audience is Audience.patient
    what = "overview" if patient else "summary"
    newest = newest_document_id(db, summary.patient_id)
    if newest is not None and newest > (summary.last_document_id or 0):
        reasons.append(f"A document was added after this {what} was made.")
    if facts_hash(facts_for(db, summary.patient_id, summary.audience)) != summary.facts_hash:
        changed = "Facts were reviewed, or a document hidden or shown," if patient else (
            "Facts were reviewed")
        reasons.append(f"{changed} after this {what} was made.")
    return reasons


# --- endpoints -------------------------------------------------------------------

router = APIRouter(tags=["summary"])

PatientStaff = Annotated[User, Depends(require_patient_access)]
Clinician = Annotated[User, Depends(require_role(Role.clinician))]


class Citation(BaseModel):
    """Where a sentence's fact comes from, so the screen can open the source page."""

    fact_id: int
    document_id: int
    document_filename: str
    page: int


class SentenceOut(BaseModel):
    text: str
    citations: list[Citation]


class SummaryOut(BaseModel):
    """A Ready summary: its kept sentences only, each with its citations."""

    id: int
    requested_by_name: str
    created_at: datetime
    finished_at: datetime | None
    out_of_date: bool
    out_of_date_reasons: list[str]
    sentences: list[SentenceOut]
    dropped_count: int  # sentences the citation check removed


class AttemptOut(BaseModel):
    """A newer attempt than the Ready summary: still Generating, or Failed and why."""

    id: int
    status: SummaryStatus
    failure_reason: str | None
    requested_by_name: str
    created_at: datetime


class SummaryView(BaseModel):
    current: SummaryOut | None  # None until a summary has been Ready once
    attempt: AttemptOut | None  # None when the latest attempt is `current`


def user_name(db: Session, user_id: int | None) -> str:
    user = db.get(User, user_id) if user_id is not None else None
    return user.full_name if user else ""


def summary_out(db: Session, summary: Summary) -> SummaryOut:
    """A Ready summary or overview as staff see it: its kept sentences with their
    citations, how many were dropped, and whether it is out of date."""
    rows = db.scalars(
        select(SummarySentence)
        .where(SummarySentence.summary_id == summary.id)
        .order_by(SummarySentence.position)
    ).all()
    cited = {i for r in rows if r.kept for i in r.fact_ids}
    sources = {
        fact.id: Citation(fact_id=fact.id, document_id=fact.document_id,
                          document_filename=filename, page=fact.to_fact().extracted.page)
        for fact, filename in db.execute(
            select(FactRow, Document.filename)
            .join(Document, Document.id == FactRow.document_id)
            .where(FactRow.id.in_(cited), FactRow.patient_id == summary.patient_id)
        ).all()
    }
    reasons = out_of_date_reasons(db, summary)
    return SummaryOut(
        id=summary.id,
        requested_by_name=user_name(db, summary.requested_by),
        created_at=summary.created_at,
        finished_at=summary.finished_at,
        out_of_date=bool(reasons),
        out_of_date_reasons=reasons,
        sentences=[
            SentenceOut(text=r.text, citations=[sources[i] for i in r.fact_ids if i in sources])
            for r in rows if r.kept
        ],
        dropped_count=sum(not r.kept for r in rows),
    )


def attempt_out(db: Session, latest: Summary | None, ready: Summary | None) -> AttemptOut | None:
    """The newest attempt when it is newer than the Ready one (Generating or Failed),
    else None; `latest` and `ready` are `newest_attempts`' answer."""
    if latest is None or latest is ready:
        return None
    return AttemptOut(id=latest.id, status=latest.status,
                      failure_reason=latest.failure_reason,
                      requested_by_name=user_name(db, latest.requested_by),
                      created_at=latest.created_at)


def _view(db: Session, patient_id: int) -> SummaryView:
    latest, ready = newest_attempts(db, patient_id, Audience.clinician)
    return SummaryView(current=summary_out(db, ready) if ready else None,
                       attempt=attempt_out(db, latest, ready))


@router.get("/patients/{patient_id}/summary")
def get_summary(patient_id: int, _: PatientStaff, db: DbSession) -> SummaryView:
    return _view(db, patient_id)


# What a request for each audience is called in its refusals, and its audit action.
_ARTICLE = {Audience.clinician: "A", Audience.patient: "An"}
_GENERATED = {Audience.clinician: AuditAction.summary_generated,
              Audience.patient: AuditAction.patient_overview_generated}


def start_attempt(db: Session, user: User, patient_id: int, audience: Audience) -> Summary:
    """Saves a new Generating attempt for `audience` with its audit entry, and hands it
    to the worker. Refused (409) while one for the same audience is still being
    written, and when there is no fact for it to be written from. An attempt past the
    job timeout lost its job, so it is failed first and does not count. The caller
    checks the user may ask. If the queue is down, the attempt is kept as Failed."""
    noun = _NOUN[audience]
    busy = f"{_ARTICLE[audience]} {noun} is already being made."
    latest, _ = newest_attempts(db, patient_id, audience)
    if latest is not None and latest.status is SummaryStatus.generating:
        raise HTTPException(status.HTTP_409_CONFLICT, busy)
    if not facts_for(db, patient_id, audience):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "There are no approved or corrected facts yet. Review the facts first.",
        )
    summary = Summary(patient_id=patient_id, requested_by=user.id, audience=audience)
    db.add(summary)
    try:
        db.flush()
    except IntegrityError:
        # Another request inserted its Generating attempt after our check: the only
        # constraint a new attempt for an existing patient and user can break is
        # `uq_summaries_one_generating`. Nothing of ours is saved or queued.
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, busy) from None
    record_audit(db, user, _GENERATED[audience], summary.id, patient_id=patient_id)
    db.commit()
    try:
        enqueue_summary(summary.id)
    except RedisError:
        log.exception("Could not queue %s %s", noun, summary.id)
        summary.status = SummaryStatus.failed
        summary.failure_reason = (
            f"The {noun} could not be queued for writing. " + _AFTER_FAILURE[audience]
        )
        summary.finished_at = datetime.now(UTC)
        db.commit()
    return summary


@router.post("/patients/{patient_id}/summaries", status_code=status.HTTP_202_ACCEPTED)
def generate_summary(patient_id: int, user: Clinician, db: DbSession) -> SummaryView:
    """Asks the worker for a new summary (`start_attempt`)."""
    check_patient_access(db, user, patient_id)
    start_attempt(db, user, patient_id, Audience.clinician)
    return _view(db, patient_id)
