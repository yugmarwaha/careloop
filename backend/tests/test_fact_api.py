from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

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


def test_facts_filter_by_status_and_document(client_as: Callable[[int], TestClient]) -> None:
    nurse = client_as(NURSE)

    waiting = nurse.get("/patients/1/facts", params={"status": ["pending", "unverified"]})
    one_document = nurse.get("/patients/1/facts", params={"document_id": 2})

    assert ids(waiting) == [1, 2]
    assert ids(one_document) == [3]
    assert nurse.get("/patients/1/facts", params={"status": "maybe"}).status_code == 422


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
