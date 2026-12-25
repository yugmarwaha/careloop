from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.audit import AuditAction, record_audit
from app.auth import SESSION_COOKIE, start_session
from app.main import app as api
from app.tables import Patient
from app.users import PatientAssignment, Role, User

# Patient 1 is assigned to the nurse and the clinician; patient 2 to the other nurse.
NURSE, CLINICIAN, ADMIN, OTHER_NURSE = 1, 2, 3, 4
CORRECTION = {"before": {"dose": 20}, "after": {"dose": 40}, "note": "confirmed with patient"}


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user. The log holds, in
    order: entries 1 to 3 for patient 1, then entry 4 for patient 2."""
    db.add_all(
        [
            Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
            Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
            User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                 role=Role.nurse, password_hash="x"),
            User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
                 role=Role.clinician, password_hash="x"),
            User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
                 role=Role.admin, password_hash="x"),
            User(id=OTHER_NURSE, email="tlee@clinic.example", full_name="Tom Lee",
                 role=Role.nurse, password_hash="x"),
        ]
    )
    db.flush()
    db.add_all(
        [
            PatientAssignment(user_id=NURSE, patient_id=1),
            PatientAssignment(user_id=CLINICIAN, patient_id=1),
            PatientAssignment(user_id=OTHER_NURSE, patient_id=2),
        ]
    )
    clinician = db.get(User, CLINICIAN)
    assert clinician is not None
    record_audit(db, clinician, AuditAction.fact_approved, 10, patient_id=1)
    record_audit(db, clinician, AuditAction.fact_corrected, 11, patient_id=1,
                 details=CORRECTION)
    record_audit(db, clinician, AuditAction.conflict_resolved, 5, patient_id=1,
                 details={"note": "stopped the old dose"})
    record_audit(db, clinician, AuditAction.fact_rejected, 20, patient_id=2)
    db.commit()

    def make(user_id: int) -> TestClient:
        user = db.get(User, user_id)
        assert user is not None
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


# --- a patient's history ----------------------------------------------------------


def test_assigned_staff_see_the_patients_history_newest_first(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(NURSE).get("/patients/1/audit")

    assert response.status_code == 200
    entries = response.json()
    assert [e["id"] for e in entries] == [3, 2, 1]
    corrected = entries[1]
    assert corrected["actor_id"] == CLINICIAN
    assert corrected["actor_name"] == "Priya Nair"
    assert corrected["action"] == "fact.corrected"
    assert (corrected["target_type"], corrected["target_id"]) == ("fact", 11)
    assert corrected["details"] == CORRECTION
    assert corrected["created_at"]


def test_a_patients_history_holds_only_that_patient(
    client_as: Callable[[int], TestClient],
) -> None:
    entries = client_as(OTHER_NURSE).get("/patients/2/audit").json()

    assert [(e["id"], e["target_id"]) for e in entries] == [(4, 20)]


def test_history_pages_by_limit_and_before_id(
    client_as: Callable[[int], TestClient],
) -> None:
    client = client_as(CLINICIAN)

    first = client.get("/patients/1/audit", params={"limit": 2}).json()
    rest = client.get("/patients/1/audit", params={"limit": 2, "before_id": first[-1]["id"]})

    assert [e["id"] for e in first] == [3, 2]
    assert [e["id"] for e in rest.json()] == [1]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 201}, {"before_id": 0}])
def test_history_refuses_a_bad_page(
    client_as: Callable[[int], TestClient], params: dict[str, int]
) -> None:
    assert client_as(NURSE).get("/patients/1/audit", params=params).status_code == 422


# --- the admin's view -------------------------------------------------------------


def test_the_admin_sees_recent_entries_across_patients(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(ADMIN).get("/audit")

    assert response.status_code == 200
    entries = response.json()
    assert [e["id"] for e in entries] == [4, 3, 2, 1]
    assert entries[0] == {
        "id": 4,
        "created_at": entries[0]["created_at"],
        "actor_name": "Priya Nair",
        "action": "fact.rejected",
        "patient_id": 2,
        "patient_name": "Amara Osei",
        "patient_mrn": "SYN-00977",
        "user_name": None,
    }


def test_the_admins_view_holds_no_clinical_content(
    client_as: Callable[[int], TestClient],
) -> None:
    body = client_as(ADMIN).get("/audit").text

    for clinical in ("details", "target_id", "confirmed with patient", "stopped the old dose"):
        assert clinical not in body


def test_the_admins_view_pages_like_a_patients_history(
    client_as: Callable[[int], TestClient],
) -> None:
    entries = client_as(ADMIN).get("/audit", params={"limit": 2, "before_id": 4}).json()

    assert [e["id"] for e in entries] == [3, 2]


