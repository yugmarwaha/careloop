"""The portal's endpoints over HTTP (`app/portal.py`), as the patient's own account.

`test_access_api.py` checks that staff and admins get 403 here and anyone signed out
401; `test_portal.py` checks the items themselves."""

from collections.abc import Callable
from datetime import date
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth import SESSION_COOKIE, start_session
from app.config import get_settings
from app.main import app as api
from app.users import User
from tests.portal_data import (
    CANARY,
    DISCHARGE,
    HIDDEN,
    LABS,
    METFORMIN,
    NURSE,
    OTHER_PATIENT,
    OTHERS,
    PATIENT,
    PDF,
    RX,
    add_record,
)

READS = ["/portal/me", "/portal/record", "/portal/documents", "/portal/history",
         "/portal/concerns"]


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient], tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch, fixed_today: date,
) -> Callable[[int], TestClient]:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    get_settings.cache_clear()
    add_record(db, tmp_path)

    def make(user_id: int) -> TestClient:
        user = db.get(User, user_id)
        assert user is not None
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


@pytest.fixture
def patient(client_as: Callable[[int], TestClient]) -> TestClient:
    return client_as(PATIENT)


@pytest.mark.parametrize("path", READS)
def test_no_portal_answer_holds_staff_only_text_or_hidden_records(
    patient: TestClient, path: str
) -> None:
    response = patient.get(path)

    assert response.status_code == 200
    # Review and correction notes, the model's corrected values, conflict reasons and
    # notes, problems, the failure reason, page text, the summary, the hiding reason
    # and staff emails all hold CANARY.
    assert CANARY not in response.text
    assert "clinic.example" not in response.text
    # The hidden document, its fact, the rejected fact and the other patient's record.
    for absent in ["misfiled.pdf", "warfarin", "gout", "LDL", "osei_labs.pdf", "Osei"]:
        assert absent not in response.text, absent


def test_me_is_the_patients_own_profile(patient: TestClient) -> None:
    body = patient.get("/portal/me").json()

    assert body == {
        "full_name": "Daniel Reyes", "date_of_birth": "1961-03-02", "age": 65,
        "sex": "male", "mrn": "SYN-00412",
        "care_team": [{"name": "Nkem Okafor", "role": "nurse"},
                      {"name": "Priya Nair", "role": "clinician"}],
        "counts": {"verified": 5, "not_yet_verified": 3},
        "open_concern_count": 0, "answered_concern_count": 0,
    }


def test_documents_are_newest_first_with_their_state_and_counts(patient: TestClient) -> None:
    documents = patient.get("/portal/documents").json()

    # RX has no date, so it is placed on its upload day, 4 Oct 2026, and says so.
    assert [(d["id"], d["document_date"], d["dated_by"], d["state"]) for d in documents] == [
        (RX, "2026-10-04", "upload", "checking"),
        (LABS, "2026-10-02", "document", "ready"),
        (DISCHARGE, "2026-06-03", "document", "ready"),
    ]
    assert [(d["item_count"], d["verified_count"]) for d in documents] == [(0, 0), (3, 1), (5, 4)]
    assert [(d["added_by_name"], d["added_by_role"]) for d in documents] == [
        ("Nkem Okafor", "nurse"), ("Priya Nair", "clinician"), ("Nkem Okafor", "nurse")]
    assert "failure_reason" not in documents[0]


def test_history_has_each_document_with_its_items(patient: TestClient) -> None:
    history = patient.get("/portal/history").json()

    assert [e["document"]["id"] for e in history] == [RX, LABS, DISCHARGE]
    assert [len(e["items"]) for e in history] == [0, 3, 5]
    assert {i["document_id"] for i in history[1]["items"]} == {LABS}


def test_another_patient_sees_only_their_own_record(
    client_as: Callable[[int], TestClient],
) -> None:
    record = client_as(OTHER_PATIENT).get("/portal/record").json()

    assert [t["name"] for t in record["test_results"]] == ["LDL"]
    assert record["medicines"] == []


def test_the_file_of_an_own_visible_document_is_served_as_staff_get_it(
    patient: TestClient,
) -> None:
    response = patient.get(f"/portal/documents/{DISCHARGE}/file")

    assert response.status_code == 200
    assert response.content == PDF
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("document_id", [HIDDEN, OTHERS, 999],
                         ids=["hidden", "another patient's", "unknown"])
def test_a_file_the_patient_may_not_see_is_the_same_404(
    patient: TestClient, document_id: int
) -> None:
    response = patient.get(f"/portal/documents/{document_id}/file")

    assert response.status_code == 404
    assert response.json() == {"detail": "Document not found."}


# --- concerns ------------------------------------------------------------------------


def test_a_concern_on_an_item_shows_on_it_and_in_the_counts(
    client_as: Callable[[int], TestClient], patient: TestClient,
) -> None:
    response = patient.post("/portal/concerns", json={
        "fact_id": METFORMIN, "message": "<script>alert(1)</script> I take 850 mg."})

    assert response.status_code == 201
    concern = response.json()
    # Markup is kept as the text it is; the page shows it as text.
    assert concern["message"] == "<script>alert(1)</script> I take 850 mg."
    assert (concern["fact_name"], concern["status"], concern["answer"]) == (
        "metformin", "open", None)
    metformin = next(i for i in patient.get("/portal/record").json()["medicines"]
                     if i["fact_id"] == METFORMIN)
    assert metformin["open_concern"] is True
    me = patient.get("/portal/me").json()
    assert (me["open_concern_count"], me["answered_concern_count"]) == (1, 0)

    again = patient.post("/portal/concerns", json={"fact_id": METFORMIN, "message": "again"})
    assert again.status_code == 409
    assert again.json()["detail"] == (
        "You already told the clinic about this. Their answer will show in Messages.")


def test_the_patient_reads_the_clinics_answer(
    client_as: Callable[[int], TestClient], patient: TestClient,
) -> None:
    concern = patient.post("/portal/concerns", json={
        "document_id": LABS, "message": "This is not my document."}).json()
    assert [d["open_concern"] for d in patient.get("/portal/documents").json()
            if d["id"] == LABS] == [True]

    client_as(NURSE).post(f"/concerns/{concern['id']}/answer",
                          json={"answer": "It is yours; it came from Northside Lab."})

    [answered] = patient.get("/portal/concerns").json()
    assert (answered["status"], answered["answer"], answered["answered_by_name"]) == (
        "answered", "It is yours; it came from Northside Lab.", "Nkem Okafor")
    me = patient.get("/portal/me").json()
    assert (me["open_concern_count"], me["answered_concern_count"]) == (0, 1)


def test_hiding_a_document_takes_its_concerns_out_of_the_portal(
    client_as: Callable[[int], TestClient], patient: TestClient,
) -> None:
    patient.post("/portal/concerns", json={"fact_id": METFORMIN, "message": "Wrong dose."})
    nurse = client_as(NURSE)

    nurse.post(f"/documents/{DISCHARGE}/portal-visibility",
               json={"hidden": True, "reason": "Filed under the wrong patient."})

    assert patient.get("/portal/concerns").json() == []
    assert patient.get("/portal/me").json()["open_concern_count"] == 0
    assert len(nurse.get("/patients/1/concerns").json()) == 1  # staff still see it


def test_a_concern_on_something_the_patient_cannot_see_is_404(patient: TestClient) -> None:
    response = patient.post("/portal/concerns", json={"document_id": HIDDEN, "message": "hi"})

    assert response.status_code == 404
    assert patient.get("/portal/concerns").json() == []
