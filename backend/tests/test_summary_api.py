from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.summary
from app.audit import AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.fact_review import approve
from app.facts import ExtractedFact, Fact, FactKind
from app.main import app as api
from app.summary import Summary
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
