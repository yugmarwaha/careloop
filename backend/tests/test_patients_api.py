from collections.abc import Callable
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.main import app as api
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


def test_a_taken_mrn_gets_409_that_names_no_patient(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    response = client_as(OTHER_NURSE).post(
        "/patients", json={"mrn": " syn-00412", "full_name": "Someone Else"})
    assert response.status_code == 409
    assert response.json() == {"detail": "The MRN SYN-00412 is already in use."}
    assert (count(db, Patient), count(db, AuditEntry)) == (2, 0)
    assert db.get(PatientAssignment, (OTHER_NURSE, 1)) is None
