"""The queue of background jobs, kept in Redis and served by the RQ worker: documents
waiting to be read, summaries waiting to be written, and patients whose drug names
wait for a generic name.

The API calls `enqueue_reading` after an upload or a Retry, `enqueue_summary` when a
clinician asks for a summary, and `enqueue_normalization` after a fact review leaves a
name without a generic name, and answers at once; the worker does the slow part
(`app.worker` for documents and names, `app.summary` for summaries). All kinds share one
queue, named `documents` for historical reasons, so one worker serves both. Start it
with:

    rq worker --url "$REDIS_URL" documents
"""

from functools import lru_cache

from redis import Redis
from rq import Callback, Queue
from rq.exceptions import DuplicateJobError

from app.config import get_settings

QUEUE_NAME = "documents"
# Reading one document, or writing one summary, takes 10 to 60 seconds per model
# call, with up to 3 retries. Reading also embeds each chunk, one short request each,
# so a document of hundreds of pages can run past this (decision sbhargava24/009).
JOB_TIMEOUT_SECONDS = 10 * 60


@lru_cache
def get_queue() -> Queue:
    return Queue(QUEUE_NAME, connection=Redis.from_url(get_settings().redis_url))


def enqueue_reading(document_id: int) -> None:
    """Queue a document for reading. The document must already be stored as Queued."""
    get_queue().enqueue(
        "app.worker.process_document",
        document_id,
        job_timeout=JOB_TIMEOUT_SECONDS,
        on_failure=Callback("app.worker.mark_failed_if_stuck"),
    )


def enqueue_summary(summary_id: int) -> None:
    """Queue a summary for writing. The summary must already be stored as Generating."""
    get_queue().enqueue(
        "app.summary.write_summary_job",
        summary_id,
        job_timeout=JOB_TIMEOUT_SECONDS,
        on_failure=Callback("app.summary.mark_failed_if_stuck"),
    )


def enqueue_normalization(patient_id: int) -> None:
    """Queue `worker.normalize_patient_job` for a patient, at most once at a time: the
    job's id is the same for every request about that patient, so while one waits or
    runs, another is not added. The job leaves no result behind and a failed one is
    forgotten after a minute, so the next review can queue it again.

    A name corrected while the job is already running waits for the next review or
    reading, because the running job has already chosen which names to ask about."""
    try:
        get_queue().enqueue(
            "app.worker.normalize_patient_job",
            patient_id,
            job_id=f"normalize-patient-{patient_id}",
            unique=True,
            job_timeout=JOB_TIMEOUT_SECONDS,
            result_ttl=0,
            failure_ttl=60,
        )
    except DuplicateJobError:
        pass  # one is already waiting or running for this patient
