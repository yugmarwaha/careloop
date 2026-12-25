import json
from collections.abc import Iterator

import pytest
from rq.exceptions import DuplicateJobError
from rq.utils import import_attribute
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import app.queue
import app.worker
from app.config import REPO_ROOT, get_settings
from app.conflicts import Conflict, ConflictRule
from app.database import Base
from app.facts import ExtractedFact, Fact, FactKind
from app.model_client import FakeBackend, ModelClient, ModelError, ModelUnavailableError
from app.tables import Document, DocumentStatus, ExtractionRunRow, FactRow, Patient
from app.worker import mark_failed_if_stuck, process_document, run_reading


@pytest.fixture
def session(monkeypatch: pytest.MonkeyPatch) -> Iterator[Session]:
    """SQLite in memory with one queued document, id 1. The worker's own sessions
    use the same database."""
    engine = create_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(app.worker, "get_engine", lambda: engine)
    with Session(engine, expire_on_commit=False) as session:
        session.add(Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"))
        session.flush()
        session.add(
            Document(
                id=1,
                patient_id=1,
                filename="referral_letter.pdf",
                mime_type="application/pdf",
                storage_path="1/referral_letter.pdf",
                uploaded_by=1,
            )
        )
        session.commit()
        yield session


def document(session: Session) -> Document:
    found = session.get(Document, 1)
    assert found is not None
    return found


def test_document_moves_from_queued_through_reading_to_done(session: Session) -> None:
    seen: list[DocumentStatus] = []

    def read(_: Session, doc: Document) -> None:
        seen.append(doc.status)

    run_reading(session, 1, read)

    assert seen == [DocumentStatus.reading]
    assert document(session).status is DocumentStatus.done
    assert document(session).failure_reason is None


def test_the_job_reads_in_its_own_session_with_the_configured_model(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = ModelClient(FakeBackend())
    reads: list[tuple[int, ModelClient]] = []
    monkeypatch.setattr(app.worker, "get_model_client", lambda: client)
    monkeypatch.setattr(app.worker, "read_step",
                        lambda _, doc, used: reads.append((doc.id, used)))

    process_document(1)

    assert reads == [(1, client)]
    session.expire_all()
    assert document(session).status is DocumentStatus.done


@pytest.mark.parametrize(
    ("error", "says"),
    [
        (ModelUnavailableError("HTTP 503 after 3 retries"), "did not respond after 3 attempts"),
        (ModelError("The model returned HTTP 400: bad schema"), "could not read this file"),
        (RuntimeError("KeyError in parser"), "CareLoop had a problem"),
    ],
)
def test_failure_marks_failed_with_plain_words_and_no_internals(
    session: Session, error: Exception, says: str
) -> None:
    def read(_: Session, __: Document) -> None:
        raise error

    run_reading(session, 1, read)

    reason = document(session).failure_reason or ""
    assert document(session).status is DocumentStatus.failed
    assert reason.startswith("referral_letter.pdf could not be read.")
    assert says in reason and "file is saved" in reason
    assert "HTTP" not in reason and "Error" not in reason


def test_a_document_that_is_not_queued_is_left_alone(session: Session) -> None:
    document(session).status = DocumentStatus.done
    session.commit()
    calls: list[int] = []

    run_reading(session, 1, lambda _, doc: calls.append(doc.id))
    run_reading(session, 99, lambda _, doc: calls.append(doc.id))  # no such document

    assert calls == []
    assert document(session).status is DocumentStatus.done


def test_enqueue_reading_queues_the_worker_job(monkeypatch: pytest.MonkeyPatch) -> None:
    jobs: list[tuple[object, ...]] = []

    class FakeQueue:
        def enqueue(self, func: str, *args: object, **kwargs: object) -> None:
            callback = kwargs["on_failure"]
            jobs.append((func, *args, kwargs["job_timeout"], callback.name))  # type: ignore[attr-defined]

    monkeypatch.setattr(app.queue, "get_queue", lambda: FakeQueue())

    app.queue.enqueue_reading(7)

    assert jobs == [
        (
            "app.worker.process_document",
            7,
            app.queue.JOB_TIMEOUT_SECONDS,
            "app.worker.mark_failed_if_stuck",
        )
    ]


def test_enqueue_summary_queues_the_writing_job(monkeypatch: pytest.MonkeyPatch) -> None:
    jobs: list[tuple[object, ...]] = []

    class FakeQueue:
        def enqueue(self, func: str, *args: object, **kwargs: object) -> None:
            callback = kwargs["on_failure"]
            jobs.append((func, *args, kwargs["job_timeout"], callback.name))  # type: ignore[attr-defined]

    monkeypatch.setattr(app.queue, "get_queue", lambda: FakeQueue())

    app.queue.enqueue_summary(4)

    # The same queue and timeout as reading, so one worker serves both.
    assert jobs == [("app.summary.write_summary_job", 4, app.queue.JOB_TIMEOUT_SECONDS,
                     "app.summary.mark_failed_if_stuck")]


def test_a_second_job_for_the_same_document_does_not_read_it_again(
    session: Session,
) -> None:
    reads: list[int] = []

    def read(inner: Session, doc: Document) -> None:
        reads.append(doc.id)
        run_reading(inner, doc.id, lambda _, d: reads.append(d.id))  # the duplicate job

    run_reading(session, 1, read)

    assert reads == [1]
    assert document(session).status is DocumentStatus.done


def test_a_crashed_job_does_not_leave_the_document_reading(session: Session) -> None:
    document(session).status = DocumentStatus.reading
    session.commit()

    class Job:
        args = (1,)

    mark_failed_if_stuck(Job(), None)

    session.expire_all()
    assert document(session).status is DocumentStatus.failed
    assert "could not be read" in (document(session).failure_reason or "")


@pytest.mark.parametrize("document_id", [1, 99])
def test_a_job_that_crashes_after_saving_changes_nothing(
    session: Session, document_id: int
) -> None:
    """Document 1 is already Done, and 99 does not exist."""
    document(session).status = DocumentStatus.done
    session.commit()

    class Job:
        args = (document_id,)

    mark_failed_if_stuck(Job(), None)

    session.expire_all()
    assert document(session).status is DocumentStatus.done
    assert document(session).failure_reason is None


# --- the queue ------------------------------------------------------------------------


def test_every_queued_name_is_a_function_the_worker_can_import(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Jobs are queued by name, so renaming a function would break them only once a
    worker picks one up."""
    names: list[str] = []

    class FakeQueue:
        def enqueue(self, func: str, *args: object, **kwargs: object) -> None:
            names.append(func)
            if "on_failure" in kwargs:
                names.append(kwargs["on_failure"].name)  # type: ignore[attr-defined]

    monkeypatch.setattr(app.queue, "get_queue", lambda: FakeQueue())

    app.queue.enqueue_reading(1)
    app.queue.enqueue_summary(1)
    app.queue.enqueue_normalization(1)

    assert len(names) == 5
    for name in names:
        assert callable(import_attribute(name)), name


def test_the_queue_is_the_one_the_compose_worker_serves(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REDIS_URL", "redis://queue.example:6380/2")
    get_settings.cache_clear()
    app.queue.get_queue.cache_clear()
    try:
        queue = app.queue.get_queue()  # connects only when a job is queued
    finally:
        get_settings.cache_clear()
        app.queue.get_queue.cache_clear()

    where = queue.connection.connection_pool.connection_kwargs
    assert (where["host"], where["port"], where["db"]) == ("queue.example", 6380, 2)
    compose = (REPO_ROOT / "docker-compose.yml").read_text()
    [command] = [line for line in compose.splitlines() if "rq" in line and "worker" in line
                 and "command" in line]
    assert queue.name in command


# --- the normalization job ------------------------------------------------------------


def test_the_normalization_job_names_the_facts_and_detects_conflicts_in_one_commit(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    session.add(ExtractionRunRow(id=1, document_id=1, model_name="m", prompt_version="v1"))
    session.flush()
    for extracted in (
        ExtractedFact(kind=FactKind.allergy, name="Penicillin V", quote="Penicillin V",
                      page=1, confidence=0.9),
        ExtractedFact(kind=FactKind.medication, name="amoxicillin", dose=500,
                      dose_unit_text="mg", frequency="TID", quote="amoxicillin 500 mg TID",
                      page=1, confidence=0.9),
    ):
        session.add(FactRow.from_fact(Fact(run_id=1, document_id=1, patient_id=1,
                                           extracted=extracted)))
    session.commit()
    answer = json.dumps({"answers": [
        {"name": "Penicillin V", "generic_name": "penicillin v", "drug_class": "penicillins"},
        {"name": "amoxicillin", "generic_name": "amoxicillin", "drug_class": "penicillins"},
    ]})
    monkeypatch.setattr(app.worker, "get_model_client",
                        lambda: ModelClient(FakeBackend([answer]), sleep=lambda _: None))

    app.worker.normalize_patient_job(1)

    with Session(session.get_bind()) as after:  # what the job committed
        assert sorted((r.normalized_name, r.drug_class)
                      for r in after.scalars(select(FactRow))) == [
            ("amoxicillin", "penicillins"), ("penicillin v", "penicillins")]
        [conflict] = after.scalars(select(Conflict))
        assert conflict.rule is ConflictRule.c2


def test_normalization_is_queued_once_per_patient(monkeypatch: pytest.MonkeyPatch) -> None:
    jobs: list[tuple[object, ...]] = []

    class FakeQueue:
        def enqueue(self, func: str, *args: object, **kwargs: object) -> None:
            if any(job[2] == kwargs["job_id"] for job in jobs):
                raise DuplicateJobError("already queued")  # what RQ does with unique=True
            jobs.append((func, *args, kwargs["job_id"], kwargs["unique"],
                         kwargs["result_ttl"], kwargs["job_timeout"]))

    monkeypatch.setattr(app.queue, "get_queue", lambda: FakeQueue())

    app.queue.enqueue_normalization(7)
    app.queue.enqueue_normalization(7)  # skipped, raises nothing
    app.queue.enqueue_normalization(8)

    assert jobs == [
        ("app.worker.normalize_patient_job", 7, "normalize-patient-7", True, 0,
         app.queue.JOB_TIMEOUT_SECONDS),
        ("app.worker.normalize_patient_job", 8, "normalize-patient-8", True, 0,
         app.queue.JOB_TIMEOUT_SECONDS),
    ]
