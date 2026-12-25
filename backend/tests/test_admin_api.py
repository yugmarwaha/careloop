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


# --- every admin route ------------------------------------------------------------

# Read from the OpenAPI schema, the app's public list of routes: FastAPI keeps an
# included router's routes inside it, not in `app.routes`.
# --- users ------------------------------------------------------------------------


def test_list_users_shows_everyone_without_password_hashes(
    client_as: Callable[[int | None], TestClient],
) -> None:
    response = client_as(ADMIN).get("/admin/users")

    assert response.status_code == 200
    users = response.json()
    assert [u["full_name"] for u in users] == [
        "Ada Admin", "Lars Berg", "Nkem Okafor", "Priya Nair",
    ]
    assert set(users[0]) == {"id", "email", "full_name", "role", "is_active", "created_at",
                             "patient_id", "patient_name"}
    assert (users[0]["patient_id"], users[0]["patient_name"]) == (None, None)
    berg = users[1]
    assert (berg["role"], berg["is_active"]) == ("clinician", False)


def test_add_user_answers_201_and_the_user_can_sign_in(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    admin = client_as(ADMIN)

    response = admin.post("/admin/users", json={
        "email": "TLee@Clinic.Example", "full_name": "Tom Lee", "role": "nurse",
        "password": PASSWORD,
    })

    assert response.status_code == 201
    body = response.json()
    assert (body["email"], body["role"], body["is_active"]) == (
        "tlee@clinic.example", "nurse", True,
    )
    signed_in = client_as(None).post(
        "/auth/login", json={"email": "tlee@clinic.example", "password": PASSWORD}
    )
    assert signed_in.status_code == 200
    assert actions(db) == [AuditAction.user_created]


def test_add_user_with_an_email_in_use_gets_409(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    response = client_as(ADMIN).post("/admin/users", json={
        "email": "LBERG@clinic.example", "full_name": "Lars Berg", "role": "clinician",
        "password": PASSWORD,
    })

    assert response.status_code == 409
    assert "lberg@clinic.example" in response.json()["detail"]
    assert actions(db) == []


@pytest.mark.parametrize(
    "change",
    [
        {"email": "not-an-email"},
        {"full_name": "   "},
        {"role": "superuser"},
        {"password": "short"},
        {"password": "x" * 1025},
    ],
)
def test_add_user_with_bad_details_gets_422(
    client_as: Callable[[int | None], TestClient], db: Session, change: dict[str, str]
) -> None:
    details = {"email": "tlee@clinic.example", "full_name": "Tom Lee", "role": "nurse",
               "password": PASSWORD} | change

    response = client_as(ADMIN).post("/admin/users", json=details)

    assert response.status_code == 422
    assert db.scalar(select(User).where(User.email == "tlee@clinic.example")) is None


# --- portal accounts --------------------------------------------------------------


def _portal_account(**change: object) -> dict[str, object]:
    return {"email": "syn-00412@patient.example", "full_name": "Daniel Reyes",
            "role": "patient", "password": PASSWORD, "patient_id": 1} | change


def test_add_a_portal_account_for_a_patient_who_can_then_sign_in(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    admin = client_as(ADMIN)

    response = admin.post("/admin/users", json=_portal_account())

    assert response.status_code == 201
    body = response.json()
    assert (body["role"], body["patient_id"], body["patient_name"]) == (
        "patient", 1, "Daniel Reyes",
    )
    [entry] = db.scalars(select(AuditEntry))
    assert (entry.action, entry.target_id) == (AuditAction.user_created, body["id"])
    assert entry.details == {"patient_id": 1}
    # The account is not part of the patient's clinical history.
    assert entry.patient_id is None
    listed = {u["email"]: u for u in admin.get("/admin/users").json()}
    assert listed["syn-00412@patient.example"]["patient_name"] == "Daniel Reyes"

    patient = client_as(None)
    signed_in = patient.post(
        "/auth/login", json={"email": "syn-00412@patient.example", "password": PASSWORD}
    )
    assert signed_in.status_code == 200
    assert patient.get("/auth/me").json()["role"] == "patient"


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"patient_id": None}, "Choose the patient this portal account is for."),
        ({"patient_id": 99}, "No patient has the id 99."),
        ({"role": "nurse"}, "Only a patient account is tied to a patient."),
        ({"role": "admin"}, "Only a patient account is tied to a patient."),
    ],
    ids=["patient without a patient", "unknown patient", "nurse with a patient",
         "admin with a patient"],
)
def test_add_user_refuses_a_patient_id_that_does_not_fit_the_role(
    client_as: Callable[[int | None], TestClient], db: Session,
    change: dict[str, object], message: str,
) -> None:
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


def test_deactivate_signs_the_user_out_at_once(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    nurse = client_as(NURSE)
    assert nurse.get("/auth/me").status_code == 200

    response = client_as(ADMIN).post(f"/admin/users/{NURSE}/deactivate")

    assert response.status_code == 200
    assert response.json()["is_active"] is False
    assert nurse.get("/auth/me").status_code == 401
    assert actions(db) == [AuditAction.user_deactivated]


@pytest.mark.parametrize(
    ("user_id", "code"), [(ADMIN, 422), (FORMER, 409), (99, 404)]
)
def test_deactivate_refusals(
    client_as: Callable[[int | None], TestClient], db: Session, user_id: int, code: int
) -> None:
    response = client_as(ADMIN).post(f"/admin/users/{user_id}/deactivate")

    assert response.status_code == code
    assert actions(db) == []


# --- patients and assignments -----------------------------------------------------


def test_list_patients_gives_only_name_mrn_and_birth_date(
    client_as: Callable[[int | None], TestClient],
) -> None:
    response = client_as(ADMIN).get("/admin/patients")

    assert response.status_code == 200
    assert response.json() == [
        {"id": 2, "mrn": "SYN-00977", "full_name": "Amara Osei", "date_of_birth": None},
        {"id": 1, "mrn": "SYN-00412", "full_name": "Daniel Reyes",
         "date_of_birth": "1961-03-02"},
    ]


def test_list_assignments_shows_staff_and_since(
    client_as: Callable[[int | None], TestClient],
) -> None:
    response = client_as(ADMIN).get("/admin/patients/1/assignments")

    assert response.status_code == 200
    [row] = response.json()
    assert set(row) == {"user_id", "full_name", "role", "is_active", "since"}
    assert (row["user_id"], row["full_name"], row["role"]) == (NURSE, "Nkem Okafor", "nurse")


def test_assign_grants_access_the_clinician_can_use(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    clinician = client_as(CLINICIAN)
    assert clinician.get("/patients/2/documents").status_code == 404

    response = client_as(ADMIN).post(
        "/admin/patients/2/assignments", json={"user_id": CLINICIAN}
    )

    assert response.status_code == 201
    assert response.json()["user_id"] == CLINICIAN
    assert clinician.get("/patients/2/documents").status_code == 200
    assert actions(db) == [AuditAction.user_assigned]


@pytest.mark.parametrize(
    ("patient_id", "user_id", "code"),
    [
        (1, NURSE, 409),  # already assigned
        (1, ADMIN, 422),  # admins are never assigned
        (1, FORMER, 422),  # deactivated
        (1, 99, 422),  # no such user
        (99, NURSE, 404),  # no such patient
    ],
)
def test_assign_refusals(
    client_as: Callable[[int | None], TestClient],
    db: Session,
    patient_id: int,
    user_id: int,
    code: int,
) -> None:
    response = client_as(ADMIN).post(
        f"/admin/patients/{patient_id}/assignments", json={"user_id": user_id}
    )

    assert response.status_code == code
    assert actions(db) == []


def test_unassign_ends_access_on_the_next_request(
    client_as: Callable[[int | None], TestClient], db: Session
) -> None:
    nurse = client_as(NURSE)
    assert nurse.get("/patients/1/documents").status_code == 200

    response = client_as(ADMIN).delete(f"/admin/patients/1/assignments/{NURSE}")

    assert response.status_code == 204
    assert nurse.get("/patients/1/documents").status_code == 404
    assert actions(db) == [AuditAction.user_unassigned]


@pytest.mark.parametrize(
    ("patient_id", "user_id", "code"),
    [(2, NURSE, 409), (99, NURSE, 404), (1, 99, 404)],
)
def test_unassign_refusals(
    client_as: Callable[[int | None], TestClient],
    db: Session,
    patient_id: int,
    user_id: int,
    code: int,
) -> None:
    response = client_as(ADMIN).delete(
        f"/admin/patients/{patient_id}/assignments/{user_id}"
    )

    assert response.status_code == code
    assert actions(db) == []


def test_admin_changes_show_in_the_admin_audit_log_with_the_patient(
    client_as: Callable[[int | None], TestClient],
) -> None:
    admin = client_as(ADMIN)
    admin.post("/admin/patients/2/assignments", json={"user_id": CLINICIAN})

    [entry] = admin.get("/audit").json()

    assert entry["action"] == "user.assigned"
    assert (entry["actor_name"], entry["patient_name"]) == ("Ada Admin", "Amara Osei")
    assert entry["user_name"] == "Priya Nair"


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
