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
    HIDDEN,
    METFORMIN,
    OTHER_PATIENT,
    OTHERS,
    PATIENT,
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


def test_no_portal_answer_holds_staff_only_text_or_hidden_records(patient: TestClient) -> None:
    for path in READS:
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


def test_another_patient_sees_only_their_own_record(
    client_as: Callable[[int], TestClient],
) -> None:
    record = client_as(OTHER_PATIENT).get("/portal/record").json()

    assert [t["name"] for t in record["test_results"]] == ["LDL"]
    assert record["medicines"] == []


def test_a_file_the_patient_may_not_see_is_the_same_404(patient: TestClient) -> None:
    for document_id in [HIDDEN, OTHERS, 999]:
        response = patient.get(f"/portal/documents/{document_id}/file")

        assert response.status_code == 404
        assert response.json() == {"detail": "Document not found."}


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
