from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.main import app as api
from app.patients import age_on
from app.tables import Patient
from app.users import PatientAssignment, Role, User

ADMIN, NURSE, CLINICIAN, OTHER_NURSE = 1, 2, 3, 4


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int | None], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user; `client_as(None)`
    is signed out. Patient 1 is assigned to the nurse and the clinician; patient 2
    to the other nurse."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes",
                date_of_birth=date(1968, 3, 2), sex="male"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
             role=Role.admin, password_hash="x"),
        User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
             role=Role.nurse, password_hash="x"),
        User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
             role=Role.clinician, password_hash="x"),
        User(id=OTHER_NURSE, email="tlee@clinic.example", full_name="Tom Lee",
             role=Role.nurse, password_hash="x"),
    ])
    db.flush()
    db.add_all([
        PatientAssignment(user_id=NURSE, patient_id=1),
        PatientAssignment(user_id=CLINICIAN, patient_id=1),
        PatientAssignment(user_id=OTHER_NURSE, patient_id=2),
    ])
    db.commit()

    def make(user_id: int | None) -> TestClient:
        client = client_for(api)
        if user_id is not None:
            user = db.get(User, user_id)
            assert user is not None
            client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


def count(db: Session, table: type) -> int:
    return db.scalar(select(func.count()).select_from(table)) or 0


NEW: dict[str, Any] = {"mrn": "syn-00500", "full_name": "Mei Chen",
                       "date_of_birth": "1963-07-14", "sex": "female"}


# --- who may call each route -------------------------------------------------------

# --- create ------------------------------------------------------------------------


@pytest.mark.parametrize("creator", [NURSE, CLINICIAN])
def test_staff_create_a_patient_they_can_open_at_once(
    client_as: Callable[[int | None], TestClient], db: Session, creator: int
) -> None:
    client = client_as(creator)
    response = client.post("/patients", json=NEW)
    assert response.status_code == 201
    body = response.json()
    assert body == {
        "id": body["id"], "mrn": "SYN-00500", "full_name": "Mei Chen",
        "date_of_birth": "1963-07-14", "age": age_on(date(1963, 7, 14), date.today()),
        "sex": "female", "waiting_count": 0, "open_conflict_count": 0, "open_concern_count": 0,
        "failed_document_count": 0, "reading_document_count": 0, "summary_status": "none",
    }
    assert client.get(f"/patients/{body['id']}").json() == body
    assert body in client.get("/patients").json()
    entry = db.scalars(select(AuditEntry)).one()
    assert (entry.actor_id, entry.action, entry.patient_id) == (
        creator, AuditAction.patient_created, body["id"])


def test_only_a_name_and_mrn_are_needed(client_as: Callable[[int | None], TestClient]) -> None:
    response = client_as(NURSE).post("/patients", json={"mrn": "SYN-00500",
                                                        "full_name": "Mei Chen"})
    assert response.status_code == 201
    assert (response.json()["age"], response.json()["sex"]) == (None, None)


def test_a_taken_mrn_gets_409_that_names_no_patient(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    response = client_as(OTHER_NURSE).post(
        "/patients", json={"mrn": " syn-00412", "full_name": "Someone Else"})
    assert response.status_code == 409
    assert response.json() == {"detail": "The MRN SYN-00412 is already in use."}
    assert (count(db, Patient), count(db, AuditEntry)) == (2, 0)
    assert db.get(PatientAssignment, (OTHER_NURSE, 1)) is None


@pytest.mark.parametrize("change", [
    {"mrn": "   "},
    {"mrn": "S" * 33},
    {"full_name": "  "},
    {"sex": "unknown"},
    {"date_of_birth": "not a date"},
])
def test_bad_details_get_422_and_save_nothing(
    client_as: Callable[[int | None], TestClient], db: Session, change: dict[str, Any]
) -> None:
    response = client_as(NURSE).post("/patients", json=NEW | change)
    assert response.status_code == 422
    assert (count(db, Patient), count(db, AuditEntry)) == (2, 0)


@pytest.mark.parametrize(("days_from_today", "status"), [(0, 201), (1, 422)])
def test_a_birth_date_can_be_today_but_not_later(
    client_as: Callable[[int | None], TestClient], db: Session, fixed_today: date,
    days_from_today: int, status: int,
) -> None:
    born = fixed_today + timedelta(days=days_from_today)
    response = client_as(NURSE).post(
        "/patients", json=NEW | {"date_of_birth": born.isoformat()})
    assert response.status_code == status
    assert count(db, Patient) == (3 if status == 201 else 2)
    if status == 201:
        assert response.json()["age"] == 0


# --- list and get ------------------------------------------------------------------


def test_one_patient_for_its_staff(client_as: Callable[[int | None], TestClient]) -> None:
    response = client_as(CLINICIAN).get("/patients/1")
    assert response.status_code == 200
    assert response.json() == {
        "id": 1, "mrn": "SYN-00412", "full_name": "Daniel Reyes",
        "date_of_birth": "1968-03-02", "age": age_on(date(1968, 3, 2), date.today()),
        "sex": "male", "waiting_count": 0, "open_conflict_count": 0, "open_concern_count": 0,
        "failed_document_count": 0, "reading_document_count": 0, "summary_status": "none",
    }


