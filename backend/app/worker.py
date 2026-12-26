"""The RQ job that reads one document: Queued -> Reading -> Done, or Failed with a reason.

Every failure ends with the document marked Failed and a reason in plain words, and
the worker keeps running (requirements.md, T4). The technical reason goes to the log.
The uploaded file is never deleted, so Retry needs no new upload.
"""

import logging
from collections.abc import Callable
from time import perf_counter

from rq import get_current_job
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import reading
from app.conflicts import detect_conflicts
from app.contradictions import add_contradictions, find_contradictions
from app.database import get_engine
from app.model_client import (
    ModelClient,
    ModelError,
    ModelUnavailableError,
    get_model_client,
)
from app.normalization import normalize_facts, normalize_patient
from app.tables import Document, DocumentStatus, FactRow

log = logging.getLogger(__name__)

# What reading does with a document: store its facts, their generic names and the
# patient's conflicts, C5 included, in the session. It must not commit: the worker
# commits once, so a failure leaves no partial facts.
ReadStep = Callable[[Session, Document], None]


def read_document(session: Session, document: Document) -> None:
    """`read_step` with the configured model: the worker's `ReadStep`."""
    read_step(session, document, get_model_client())


def read_step(session: Session, document: Document, client: ModelClient) -> None:
    """Everything reading a document stores, for the caller to commit at once: the model's
    checked facts (`reading.read_document`), the generic name and class of each
    medication and allergy among them (`normalization.normalize_facts`), the model's
    contradictions with the patient's other documents (`contradictions`), and the
    patient's conflicts with those facts in (`conflicts.detect_conflicts`). So a Done
    document already has its conflicts, C1 to C5. A normalization or contradiction
    check failure leaves those empty and the document Done; any other failure rolls
    everything back.

    The contradiction check asks the model before detection locks the patient, so no
    model call runs while a review of the patient waits; its C5s are stored after
    detection, so a pair C1 to C3 already flags is not stored twice.

    The evaluation reads through this same step, so it scores what the app stores
    (`docs/decisions/dgupta57/021-one-read-step-for-worker-and-evaluation.md`)."""
    reading.read_document(session, document, client)
    facts = session.scalars(select(FactRow).where(FactRow.document_id == document.id))
    normalize_facts(session, facts, client)
    contradictions = find_contradictions(session, document, client)
    detect_conflicts(session, document.patient_id)
    add_contradictions(session, document.patient_id, contradictions)


def normalize_patient_job(patient_id: int) -> None:
    """The RQ job a fact review queues when a name has no generic name yet: asks the
    model for the patient's uncached names, then runs the conflict rules again, in one
    commit. Facts are locked before the patient, the order every path keeps."""
    with Session(get_engine(), expire_on_commit=False) as session:
        normalize_patient(session, patient_id, get_model_client())
        detect_conflicts(session, patient_id)
        session.commit()


def failure_reason(document: Document, error: Exception) -> str:
    """The sentence the user sees on a Failed document: it names the file, says what
    went wrong, and says what to do next. No codes or internal error text."""
    if isinstance(error, reading.DocumentUnreadable):
        # Retry would read the same broken file, so ask for a working copy instead.
        return f"{document.filename} could not be read. {error} Upload a copy that opens."
    if isinstance(error, ModelUnavailableError):
        what = "The AI service did not respond after 3 attempts."
    elif isinstance(error, ModelError):
        what = "The AI service could not read this file."
    else:
        what = "CareLoop had a problem while reading it."
    return f"{document.filename} could not be read. {what} The file is saved; try Retry."


def process_document(document_id: int) -> None:
    """The RQ job. Opens its own session, because it runs outside any request."""
    with Session(get_engine(), expire_on_commit=False) as session:
        run_reading(session, document_id, read_document)


def run_reading(session: Session, document_id: int, read: ReadStep) -> None:
    # Claim the document in one statement, so two jobs for it (a double Retry)
    # cannot both read it: only one sees it still Queued.
    started = perf_counter()
    job = get_current_job()
    owner = job.id if job else None
    document = session.execute(
        update(Document)
        .where(Document.id == document_id, Document.status == DocumentStatus.queued)
        .values(status=DocumentStatus.reading, failure_reason=None, reading_job_id=owner)
        .returning(Document)
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    session.commit()
    if document is None:
        _report("skipped", started)
        return

    try:
        read(session, document)
    except Exception as error:  # every failure must end as Failed, so catch them all
        session.rollback()  # drop facts stored before the failure
        log.warning("Reading document %s failed", document_id, exc_info=error)
        outcome = DocumentStatus.failed
        reason: str | None = failure_reason(document, error)
    else:
        outcome = DocumentStatus.done
        reason = None

    # A timed-out job may finish after a clinician has queued a new attempt.
    # Only the owner may commit its facts and the final document status.
    finished = session.scalar(
        update(Document)
        .where(
            Document.id == document_id,
            Document.status == DocumentStatus.reading,
            Document.reading_job_id == owner,
        )
        .values(status=outcome, failure_reason=reason, reading_job_id=None)
        .returning(Document.id)
    )
    if finished is None:
        session.rollback()
        _report("superseded", started)
        return
    session.commit()
    _report(outcome.value, started)


def _report(outcome: str, started: float) -> None:
    # Use RQ's configured log handler. Keep identifiers and document text out.
    logging.getLogger("rq.worker").info(
        "document_read outcome=%s elapsed_ms=%.1f", outcome, (perf_counter() - started) * 1000
    )


def mark_failed_if_stuck(job: object, connection: object, *exc_info: object) -> None:
    """RQ calls this when the job itself crashed, for example because the database
    dropped while the failure was being saved. Without it the document would stay
    Reading, where Retry cannot reach it."""
    document_id = job.args[0]  # type: ignore[attr-defined]
    with Session(get_engine()) as session:
        # Recheck the status under a row lock so a concurrent completion cannot
        # be overwritten between the check and the failure update.
        document = session.scalar(
            select(Document)
            .where(
                Document.id == document_id,
                Document.status == DocumentStatus.reading,
                Document.reading_job_id == getattr(job, "id", None),
            )
            .with_for_update()
        )
        if document is not None:
            document.reading_job_id = None
            document.status = DocumentStatus.failed
            document.failure_reason = failure_reason(document, RuntimeError())
            session.commit()
            logging.getLogger("rq.worker").warning("document_read outcome=crash_recovered")
