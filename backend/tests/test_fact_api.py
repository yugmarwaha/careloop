from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.fact_review import approve
from app.facts import ExtractedFact, Fact, FactKind, FactStatus
from app.main import app as api
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import PatientAssignment, Role, User

# Patient 1 is assigned to the nurse and the clinician; patient 2 to the other clinician.
NURSE, CLINICIAN, ADMIN, OTHER_CLINICIAN = 1, 2, 3, 4

METFORMIN = ExtractedFact(
    kind=FactKind.medication, name="metformin", dose=500, dose_unit_text="mg",
    frequency="BID", route="oral", quote="Metformin 500 mg by mouth twice daily",
    page=2, confidence=0.98,
)
PENICILLIN = ExtractedFact(
    kind=FactKind.allergy, name="penicillin", reaction="rash",
    quote="Penicillin (rash)", page=2, confidence=0.97,
)
CKD = ExtractedFact(
    kind=FactKind.diagnosis, name="chronic kidney disease, stage 2",
    quote="CKD stage 2, stable", page=1, confidence=0.6,
)
CORRECTED_METFORMIN = {
    "kind": "medication", "name": "metformin", "dose": 850, "dose_unit_text": "mg",
    "frequency": "BID", "route": "oral",
}


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user. Patient 1 has
    discharge.pdf (fact 1, pending; fact 2, unverified) and labs.pdf (fact 3, approved
    by the clinician). Patient 2 has fact 4, pending."""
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
            User(id=OTHER_CLINICIAN, email="jdoe@clinic.example", full_name="Jo Doe",
                 role=Role.clinician, password_hash="x"),
        ]
    )
    db.flush()
    db.add_all(
        [
            PatientAssignment(user_id=NURSE, patient_id=1),
            PatientAssignment(user_id=CLINICIAN, patient_id=1),
            PatientAssignment(user_id=OTHER_CLINICIAN, patient_id=2),
        ]
    )
    for doc_id, patient_id, name in [(1, 1, "discharge.pdf"), (2, 1, "labs.pdf"),
                                     (3, 2, "rx.pdf")]:
        db.add(Document(id=doc_id, patient_id=patient_id, filename=name,
                        mime_type="application/pdf", storage_path=f"{patient_id}/{name}",
                        uploaded_by=NURSE))
        db.flush()
        db.add(ExtractionRunRow(id=doc_id, document_id=doc_id, model_name="m",
                                prompt_version="v1"))
    db.flush()
    facts = [
        (1, 1, 1, FactStatus.pending, METFORMIN),
        (2, 1, 1, FactStatus.unverified, CKD),
        (3, 2, 1, FactStatus.pending, PENICILLIN),
        (4, 3, 2, FactStatus.pending, METFORMIN),
    ]
    for fact_id, doc_id, patient_id, fact_status, extracted in facts:
        db.add(FactRow.from_fact(Fact(id=fact_id, run_id=doc_id, document_id=doc_id,
                                      patient_id=patient_id, status=fact_status,
                                      extracted=extracted)))
    db.commit()
    clinician, fact_3 = db.get(User, CLINICIAN), db.get(FactRow, 3)
    assert clinician is not None and fact_3 is not None
    approve(db, clinician, fact_3, note="seen on the discharge letter too")

    def make(user_id: int) -> TestClient:
        user = db.get(User, user_id)
        assert user is not None
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


def ids(response: Any) -> list[int]:
    assert response.status_code == 200, response.text
    return [fact["id"] for fact in response.json()]


# --- listing and reading ------------------------------------------------------------


def test_assigned_staff_list_the_patients_facts_by_document(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(NURSE).get("/patients/1/facts")

    assert ids(response) == [1, 2, 3]
    pending, _, approved = response.json()
    assert pending["document_filename"] == "discharge.pdf"
    assert pending["status"] == "pending"
    assert pending["extracted"]["quote"] == "Metformin 500 mg by mouth twice daily"
    assert pending["extracted"]["confidence"] == 0.98
    assert pending["current"]["dose"] == 500
    assert "quote" not in pending["current"]
    assert pending["correction"] is None
    assert pending["review"] is None
    assert pending["problems"] == []  # why a fact is Unverified; this one passed
    assert approved["status"] == "approved"
    assert approved["review"]["reviewer_name"] == "Priya Nair"
    assert approved["review"]["note"] == "seen on the discharge letter too"


def test_facts_filter_by_status_and_document(client_as: Callable[[int], TestClient]) -> None:
    nurse = client_as(NURSE)

    waiting = nurse.get("/patients/1/facts", params={"status": ["pending", "unverified"]})
    one_document = nurse.get("/patients/1/facts", params={"document_id": 2})

    assert ids(waiting) == [1, 2]
    assert ids(one_document) == [3]
    assert nurse.get("/patients/1/facts", params={"status": "maybe"}).status_code == 422


# --- reviewing ----------------------------------------------------------------------


def test_a_clinician_approves_a_fact(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    response = client_as(CLINICIAN).post("/facts/1/approve", json={"note": "matches"})

    assert response.status_code == 200
    fact = response.json()
    assert fact["status"] == "approved"
    assert fact["review"]["reviewed_by"] == CLINICIAN
    assert fact["review"]["note"] == "matches"
    entry = db.scalars(select(AuditEntry).order_by(AuditEntry.id.desc())).first()
    assert entry is not None
    assert (entry.action, entry.target_id) == (AuditAction.fact_approved, 1)


def test_a_clinician_corrects_a_fact_and_geminis_values_stay(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(CLINICIAN).post(
        "/facts/1/correct",
        json={"values": CORRECTED_METFORMIN, "note": "confirmed 850 mg with patient"},
    )

    assert response.status_code == 200
    fact = response.json()
    assert fact["status"] == "corrected"
    assert fact["extracted"]["dose"] == 500
    assert fact["current"]["dose"] == 850
    assert fact["correction"]["note"] == "confirmed 850 mg with patient"
    assert fact["correction"]["corrected_by"] == CLINICIAN


def test_a_clinician_rejects_an_unverified_fact(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(CLINICIAN).post("/facts/2/reject", json={})

    assert response.status_code == 200
    assert response.json()["status"] == "rejected"
    assert response.json()["review"]["note"] is None


def test_each_fact_says_whether_approving_it_needs_an_acknowledgement(
    client_as: Callable[[int], TestClient],
) -> None:
    facts = client_as(NURSE).get("/patients/1/facts").json()

    assert [fact["needs_acknowledgement"] for fact in facts] == [False, True, False]


def test_approving_an_unverified_fact_without_an_acknowledgement_answers_422(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    clinician = client_as(CLINICIAN)
    before = db.scalar(select(func.count(AuditEntry.id)))

    response = clinician.post("/facts/2/approve", json={"acknowledge_unverified": False})

    assert response.status_code == 422
    assert response.json()["detail"].startswith("This fact is Unverified:")
    assert clinician.get("/facts/2").json()["status"] == "unverified"
    assert db.scalar(select(func.count(AuditEntry.id))) == before


def test_an_acknowledged_approval_of_an_unverified_fact_is_in_the_audit_log(
    db: Session, client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(CLINICIAN).post(
        "/facts/2/approve", json={"acknowledge_unverified": True, "note": "on the scan"})

    assert response.status_code == 200
    assert response.json()["status"] == "approved"
    entry = db.scalars(select(AuditEntry).order_by(AuditEntry.id.desc())).first()
    assert entry is not None
    assert (entry.action, entry.target_id) == (AuditAction.fact_approved, 2)
    assert entry.details is not None and entry.details["acknowledged_unverified"] is True


def test_a_clinician_undoes_a_decision(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    response = client_as(CLINICIAN).post("/facts/3/reopen", json={})

    assert response.status_code == 200
    fact = response.json()
    assert (fact["status"], fact["review"], fact["correction"]) == ("pending", None, None)
    entry = db.scalars(select(AuditEntry).order_by(AuditEntry.id.desc())).first()
    assert entry is not None
    assert (entry.action, entry.target_id) == (AuditAction.fact_reopened, 3)
    assert entry.details is not None
    assert entry.details["undone"]["note"] == "seen on the discharge letter too"


def test_undoing_a_fact_that_waits_answers_409(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(CLINICIAN).post("/facts/1/reopen", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "This fact is already waiting for review."}


def test_repeating_a_decision_answers_409(client_as: Callable[[int], TestClient]) -> None:
    clinician = client_as(CLINICIAN)
    assert clinician.post("/facts/1/reject", json={}).status_code == 200

    again = clinician.post("/facts/1/reject", json={})

    assert again.status_code == 409
    assert again.json() == {"detail": "This fact is already rejected."}


def test_a_wrong_correction_answers_422_and_changes_nothing(
    client_as: Callable[[int], TestClient],
) -> None:
    clinician = client_as(CLINICIAN)

    another_kind = clinician.post(
        "/facts/1/correct", json={"values": {"kind": "allergy", "name": "metformin"}}
    )
    bad_dose = clinician.post(
        "/facts/1/correct", json={"values": {**CORRECTED_METFORMIN, "dose": -1}}
    )

    assert another_kind.status_code == 422
    assert "cannot change what kind of fact" in another_kind.json()["detail"]
    assert bad_dose.status_code == 422
    assert bad_dose.json()["detail"] == "The dose must be a positive number."
    assert clinician.get("/facts/1").json()["status"] == "pending"


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/facts/1/correct", {"note": "no values"}),
        ("/facts/1/approve", {"note": "x" * 1001}),
    ],
    ids=["correction without values", "note too long"],
)
def test_a_malformed_review_is_refused(
    client_as: Callable[[int], TestClient], path: str, body: dict[str, Any]
) -> None:
    assert client_as(CLINICIAN).post(path, json=body).status_code == 422


