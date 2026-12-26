from collections.abc import Callable
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.main import app as api
from app.tables import Patient
from app.users import PatientAssignment, Role, User

ADMIN, NURSE, CLINICIAN, FORMER = 1, 2, 3, 4
PASSWORD = "correct horse battery"


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int | None], TestClient]:
    """`client_as(ADMIN)` is a test client signed in as that user; `client_as(None)`
    is signed out. Patient 1 is assigned to the nurse; patient 2 to nobody."""
    db.add_all(
        [
            Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes",
                    date_of_birth=date(1961, 3, 2), sex="male"),
            Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
            User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
                 role=Role.admin, password_hash="x"),
            User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                 role=Role.nurse, password_hash="x"),
            User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
                 role=Role.clinician, password_hash="x"),
            User(id=FORMER, email="lberg@clinic.example", full_name="Lars Berg",
                 role=Role.clinician, password_hash="x", is_active=False),
        ]
    )
    db.flush()
    db.add(PatientAssignment(user_id=NURSE, patient_id=1))
    db.commit()

    def make(user_id: int | None) -> TestClient:
        client = client_for(api)
        if user_id is not None:
            user = db.get(User, user_id)
            assert user is not None
            client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


def actions(db: Session) -> list[AuditAction]:
    return list(db.scalars(select(AuditEntry.action).order_by(AuditEntry.id)))


# Read from the OpenAPI schema, the app's public list of routes: FastAPI keeps an
# included router's routes inside it, not in `app.routes`.


def _portal_account(**change: object) -> dict[str, object]:
    return {"email": "syn-00412@patient.example", "full_name": "Daniel Reyes",
            "role": "patient", "password": PASSWORD, "patient_id": 1} | change


def test_add_user_refuses_a_patient_id_that_does_not_fit_the_role(
    client_as: Callable[[int | None], TestClient], db: Session,
) -> None:
    cases: list[tuple[dict[str, object], str]] = [
        ({"patient_id": None}, "Choose the patient this portal account is for."),
        ({"patient_id": 99}, "No patient has the id 99."),
        ({"role": "nurse"}, "Only a patient account is tied to a patient."),
        ({"role": "admin"}, "Only a patient account is tied to a patient."),
    ]
    for change, message in cases:
        response = client_as(ADMIN).post("/admin/users", json=_portal_account(**change))

        assert response.status_code == 422
        assert response.json()["detail"] == message
        assert db.scalar(select(User).where(User.email == "syn-00412@patient.example")) is None
        assert actions(db) == []


def test_a_patient_with_a_portal_account_cannot_get_a_second(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    admin = client_as(ADMIN)
    assert admin.post("/admin/users", json=_portal_account()).status_code == 201

    response = admin.post("/admin/users", json=_portal_account(email="dreyes@patient.example"))

    assert response.status_code == 409
    assert response.json()["detail"] == "This patient already has a portal account."
    assert actions(db) == [AuditAction.user_created]


def test_a_portal_account_cannot_be_assigned_to_a_patient(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    admin = client_as(ADMIN)
    account = admin.post("/admin/users", json=_portal_account()).json()

    response = admin.post("/admin/patients/2/assignments", json={"user_id": account["id"]})

    assert response.status_code == 422
    assert actions(db) == [AuditAction.user_created]
    assert db.scalar(select(PatientAssignment).where(
        PatientAssignment.user_id == account["id"])) is None


def test_deactivate_refusals(client_as: Callable[[int | None], TestClient], db: Session) -> None:
    for user_id, code in [(ADMIN, 422), (FORMER, 409), (99, 404)]:
        response = client_as(ADMIN).post(f"/admin/users/{user_id}/deactivate")

        assert response.status_code == code
        assert actions(db) == []


def test_assign_refusals(client_as: Callable[[int | None], TestClient], db: Session) -> None:
    for patient_id, user_id, code in [
        (1, NURSE, 409),  # already assigned
        (1, ADMIN, 422),  # admins are never assigned
        (1, FORMER, 422),  # deactivated
        (1, 99, 422),  # no such user
        (99, NURSE, 404),  # no such patient
    ]:
        response = client_as(ADMIN).post(
            f"/admin/patients/{patient_id}/assignments", json={"user_id": user_id}
        )

        assert response.status_code == code
        assert actions(db) == []


def test_unassign_refusals(client_as: Callable[[int | None], TestClient], db: Session) -> None:
    for patient_id, user_id, code in [(2, NURSE, 409), (99, NURSE, 404), (1, 99, 404)]:
        response = client_as(ADMIN).delete(
            f"/admin/patients/{patient_id}/assignments/{user_id}"
        )

        assert response.status_code == code
        assert actions(db) == []


def test_each_admin_change_names_the_user_it_changed(
    client_as: Callable[[int | None], TestClient],
) -> None:
    admin = client_as(ADMIN)
    admin.post("/admin/patients/1/assignments", json={"user_id": CLINICIAN})
    admin.delete(f"/admin/patients/1/assignments/{NURSE}")
    admin.post(f"/admin/users/{NURSE}/deactivate")

    entries = admin.get("/audit").json()

    assert [(e["action"], e["user_name"]) for e in entries] == [
        ("user.deactivated", "Nkem Okafor"),
        ("user.unassigned", "Nkem Okafor"),
        ("user.assigned", "Priya Nair"),
    ]
