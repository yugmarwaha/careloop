import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.summary
from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.fact_review import approve
from app.facts import ExtractedFact, Fact, FactKind
from app.main import app as api
from app.model_client import FakeBackend, ModelClient
from app.summary import Audience, Summary, SummaryStatus, run_writing
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import PatientAssignment, Role, User

# Patient 1 is assigned to the nurse and the clinician; patient 2 to the other clinician.
NURSE, CLINICIAN, ADMIN, OTHER_CLINICIAN = 1, 2, 3, 4

METFORMIN = ExtractedFact(kind=FactKind.medication, name="metformin", dose=500,
                          dose_unit_text="mg", frequency="BID", quote="Metformin 500 mg BID",
                          page=2, confidence=0.98)
PENICILLIN = ExtractedFact(kind=FactKind.allergy, name="penicillin", reaction="rash",
                           quote="Penicillin (rash)", page=3, confidence=0.97)


@pytest.fixture
def queued(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The summary ids handed to the queue, instead of a real Redis."""
    calls: list[int] = []
    monkeypatch.setattr(app.summary, "enqueue_summary", calls.append)
    return calls


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient], queued: list[int]
) -> Callable[[int], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user. Patient 1 has
    discharge.pdf with fact 1 (metformin, approved) and fact 2 (penicillin, pending)."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        *[User(id=uid, email=f"{name}@clinic.example", full_name=full, role=role,
               password_hash="x")
          for uid, name, full, role in [
              (NURSE, "nokafor", "Nkem Okafor", Role.nurse),
              (CLINICIAN, "pnair", "Priya Nair", Role.clinician),
              (ADMIN, "admin", "Ada Admin", Role.admin),
              (OTHER_CLINICIAN, "jdoe", "Jo Doe", Role.clinician)]],
    ])
    db.flush()
    db.add_all([PatientAssignment(user_id=NURSE, patient_id=1),
                PatientAssignment(user_id=CLINICIAN, patient_id=1),
                PatientAssignment(user_id=OTHER_CLINICIAN, patient_id=2)])
    db.add(Document(id=1, patient_id=1, filename="discharge.pdf",
                    mime_type="application/pdf", storage_path="x", uploaded_by=NURSE))
    db.flush()
    db.add(ExtractionRunRow(id=1, document_id=1, model_name="m", prompt_version="v1"))
    db.flush()
    db.add_all([FactRow.from_fact(Fact(id=i, run_id=1, document_id=1, patient_id=1,
                                       extracted=e))
                for i, e in [(1, METFORMIN), (2, PENICILLIN)]])
    db.commit()
    approve(db, user(db, CLINICIAN), fact(db, 1))

    def make(user_id: int) -> TestClient:
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user(db, user_id)))
        return client

    return make


def user(db: Session, user_id: int) -> User:
    found = db.get(User, user_id)
    assert found is not None
    return found


def fact(db: Session, fact_id: int) -> FactRow:
    found = db.get(FactRow, fact_id)
    assert found is not None
    return found


def write(db: Session, summary_id: int, *sentences: tuple[str, list[int]]) -> None:
    """What the worker does, with a fake model that answers `sentences`."""
    answer = json.dumps({"sentences": [{"text": t, "fact_ids": f} for t, f in sentences]})
    run_writing(db, summary_id, ModelClient(FakeBackend([answer]), sleep=lambda _: None))


def ready_summary(db: Session, client: TestClient) -> int:
    summary_id = client.post("/patients/1/summaries").json()["attempt"]["id"]
    write(db, summary_id, ("The patient takes metformin 500 mg twice daily.", [1]),
          ("The patient takes aspirin.", [7]))
    return int(summary_id)


# --- asking for a summary -------------------------------------------------------------


def test_there_is_no_summary_at_first(client_as: Callable[[int], TestClient]) -> None:
    assert client_as(NURSE).get("/patients/1/summary").json() == {
        "current": None, "attempt": None,
    }


def test_a_clinician_asks_for_a_summary_and_the_worker_gets_it(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    response = client_as(CLINICIAN).post("/patients/1/summaries")

    assert response.status_code == 202
    attempt = response.json()["attempt"]
    assert (attempt["status"], attempt["requested_by_name"]) == ("generating", "Priya Nair")
    assert response.json()["current"] is None
    assert queued == [attempt["id"]]
    entry = db.scalars(select(AuditEntry).order_by(AuditEntry.id.desc())).first()
    assert entry is not None
    assert (entry.action, entry.target_id) == (AuditAction.summary_generated, attempt["id"])


def test_one_summary_is_written_at_a_time(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    clinician = client_as(CLINICIAN)
    first = clinician.post("/patients/1/summaries").json()["attempt"]["id"]

    again = clinician.post("/patients/1/summaries")
    assert again.status_code == 409
    assert again.json() == {"detail": "A summary is already being made."}

    # One left Generating past the job timeout lost its job, so a new one may start.
    stuck = db.get(Summary, first)
    assert stuck is not None
    stuck.created_at = datetime.now(UTC) - timedelta(minutes=11)
    db.commit()
    assert clinician.post("/patients/1/summaries").status_code == 202
    assert len(queued) == 2


def test_a_lost_attempt_reads_as_failed_and_can_be_asked_again(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    """Its worker died without calling back: past the job timeout the screen gets a
    Failed attempt with its reason, which stops its polling and shows Generate again."""
    clinician = client_as(CLINICIAN)
    first = clinician.post("/patients/1/summaries").json()["attempt"]["id"]
    lost = db.get(Summary, first)
    assert lost is not None
    lost.created_at = datetime.now(UTC) - timedelta(minutes=11)
    db.commit()

    attempt = client_as(NURSE).get("/patients/1/summary").json()["attempt"]

    assert (attempt["id"], attempt["status"]) == (first, "failed")
    assert attempt["failure_reason"] == (
        "The summary could not be made. It was still not written after 10 minutes. "
        "The last summary is unchanged. Try Generate again."
    )
    assert clinician.post("/patients/1/summaries").status_code == 202
    assert len(queued) == 2


def test_two_requests_at_once_make_one_summary(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The second request passed the check before the first inserted its attempt: the
    database refuses its insert, and it gets the same 409 with nothing saved."""
    clinician = client_as(CLINICIAN)
    first = clinician.post("/patients/1/summaries").json()["attempt"]["id"]
    monkeypatch.setattr(app.summary, "newest_attempts", lambda *_: (None, None))
    audited = len(db.scalars(select(AuditEntry)).all())

    again = clinician.post("/patients/1/summaries")

    assert again.status_code == 409
    assert again.json() == {"detail": "A summary is already being made."}
    assert db.scalars(select(Summary.id)).all() == [first]
    assert len(db.scalars(select(AuditEntry)).all()) == audited
    assert queued == [first]


def test_a_summary_needs_an_approved_fact(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    fact(db, 1).status = "pending"  # type: ignore[assignment]
    db.commit()

    response = client_as(CLINICIAN).post("/patients/1/summaries")

    assert response.status_code == 409
    assert "no approved or corrected facts" in response.json()["detail"]
    assert queued == []


def test_a_down_queue_fails_the_attempt_with_plain_words(
    client_as: Callable[[int], TestClient], monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(_: int) -> None:
        raise RedisConnectionError("refused")

    monkeypatch.setattr(app.summary, "enqueue_summary", down)

    attempt = client_as(CLINICIAN).post("/patients/1/summaries").json()["attempt"]

    assert attempt["status"] == "failed"
    assert attempt["failure_reason"] == (
        "The summary could not be queued for writing. "
        "The last summary is unchanged. Try Generate again."
    )


# --- reading it -----------------------------------------------------------------------


def test_a_ready_summary_shows_kept_sentences_with_their_sources(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    ready_summary(db, client_as(CLINICIAN))

    view = client_as(NURSE).get("/patients/1/summary").json()

    assert view["attempt"] is None
    current = view["current"]
    assert current["sentences"] == [{
        "text": "The patient takes metformin 500 mg twice daily.",
        "citations": [{"fact_id": 1, "document_id": 1, "document_filename": "discharge.pdf",
                       "page": 2}],
    }]
    assert current["dropped_count"] == 1
    assert (current["out_of_date"], current["out_of_date_reasons"]) == (False, [])
    assert current["requested_by_name"] == "Priya Nair"


def test_a_new_document_makes_the_summary_out_of_date(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    ready_summary(db, client_as(CLINICIAN))
    db.add(Document(id=2, patient_id=1, filename="labs.pdf", mime_type="application/pdf",
                    storage_path="y", uploaded_by=NURSE))
    db.commit()

    current = client_as(NURSE).get("/patients/1/summary").json()["current"]

    assert current["out_of_date"] is True
    assert current["out_of_date_reasons"] == [
        "A document was added after this summary was made.",
    ]


def test_a_review_after_the_summary_makes_it_out_of_date(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    clinician = client_as(CLINICIAN)
    ready_summary(db, clinician)

    clinician.post("/facts/2/approve", json={})

    current = clinician.get("/patients/1/summary").json()["current"]
    assert current["out_of_date_reasons"] == ["Facts were reviewed after this summary was made."]


def test_a_failed_attempt_shows_beside_the_last_summary(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    clinician = client_as(CLINICIAN)
    ready_id = ready_summary(db, clinician)
    failed_id = clinician.post("/patients/1/summaries").json()["attempt"]["id"]
    write(db, failed_id, ("The patient is well.", []))

    view = clinician.get("/patients/1/summary").json()

    assert view["current"]["id"] == ready_id
    assert view["attempt"]["id"] == failed_id
    assert view["attempt"]["status"] == SummaryStatus.failed.value
    assert "None of the AI's sentences could be traced" in view["attempt"]["failure_reason"]




def test_a_newer_patient_overview_changes_nothing_on_the_summary_tab(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    clinician = client_as(CLINICIAN)
    summary_id = ready_summary(db, clinician)
    before = clinician.get("/patients/1/summary").json()
    listed = clinician.get("/patients/1").json()["summary_status"]
    db.add_all([
        Summary(patient_id=1, requested_by=CLINICIAN, audience=Audience.patient,
                status=SummaryStatus.ready, last_document_id=1, facts_hash="x"),
        Summary(patient_id=1, requested_by=CLINICIAN, audience=Audience.patient),
    ])
    db.commit()

    after = clinician.get("/patients/1/summary").json()
    assert after == before
    assert after["current"]["id"] == summary_id
    assert after["attempt"] is None
    assert clinician.get("/patients/1").json()["summary_status"] == listed == "ready"


def test_a_generating_overview_does_not_block_a_summary(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    db.add(Summary(patient_id=1, requested_by=CLINICIAN, audience=Audience.patient))
    db.commit()
    response = client_as(CLINICIAN).post("/patients/1/summaries")
    assert response.status_code == 202
    assert response.json()["attempt"]["status"] == "generating"
