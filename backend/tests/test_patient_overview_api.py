"""The patient overview's staff endpoints and `GET /portal/overview` over HTTP
(`app/patient_overview.py`, `app/portal.py`). `test_access_api.py` checks who is
refused; this file checks what the allowed users get."""

from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.summary
from app.audit import AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.config import get_settings
from app.main import app as api
from app.summary import Audience, Summary, SummaryStatus
from app.tables import Document
from app.users import User
from tests.portal_data import CANARY, CLINICIAN, DISCHARGE, NURSE, PATIENT, add_record
from tests.test_patient_overview import overview, resolve_conflicts

CONFLICT_OPEN = "1 possible conflict is still open. Resolve it first."


@pytest.fixture
def queued(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    calls: list[int] = []
    monkeypatch.setattr(app.summary, "enqueue_summary", calls.append)
    return calls


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient], tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch, fixed_today: date, queued: list[int],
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


def approval(client: TestClient, overview_id: int) -> Any:
    return client.post(f"/patients/1/patient-overviews/{overview_id}/approval")


def test_there_is_no_overview_at_first(client_as: Callable[[int], TestClient]) -> None:
    assert client_as(NURSE).get("/patients/1/patient-overview").json() == {
        "current": None, "attempt": None}
    assert client_as(PATIENT).get("/portal/overview").json() is None


def test_a_clinician_asks_for_an_overview_and_the_worker_gets_it(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    response = client_as(CLINICIAN).post("/patients/1/patient-overviews")

    assert response.status_code == 202
    attempt = response.json()["attempt"]
    assert attempt["status"] == "generating"
    assert queued == [attempt["id"]]
    saved = db.get(Summary, attempt["id"])
    assert saved is not None and saved.audience is Audience.patient
    assert db.scalars(select(AuditEntry.action).where(
        AuditEntry.target_id == attempt["id"])).all() == ["patient_overview.generated"]


def test_one_overview_is_made_at_a_time(client_as: Callable[[int], TestClient]) -> None:
    clinician = client_as(CLINICIAN)
    clinician.post("/patients/1/patient-overviews")
    response = clinician.post("/patients/1/patient-overviews")
    assert (response.status_code, response.json()) == (
        409, {"detail": "An overview is already being made."})
    # The clinician summary is a separate attempt and is not blocked.
    assert clinician.post("/patients/1/summaries").status_code == 202


def test_the_staff_view_shows_the_overview_with_its_blockers(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    attempt = overview(db)

    current = client_as(NURSE).get("/patients/1/patient-overview").json()["current"]

    assert current["id"] == attempt.id
    assert [s["text"] for s in current["sentences"]] == ["Your records list metformin 500 mg."]
    assert current["sentences"][0]["citations"][0]["fact_id"] == 1
    assert current["dropped_count"] == 1
    assert (current["approved"], current["approved_by_name"], current["approved_at"]) == (
        False, None, None)
    assert current["approval_blockers"] == [CONFLICT_OPEN]


def test_an_open_conflict_refuses_approval(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    attempt = overview(db)
    response = approval(client_as(CLINICIAN), attempt.id)
    assert (response.status_code, response.json()) == (409, {"detail": CONFLICT_OPEN})


def test_a_clinician_approves_and_the_patient_sees_it(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    resolve_conflicts(db)
    attempt = overview(db)

    response = approval(client_as(CLINICIAN), attempt.id)

    assert response.status_code == 200
    current = response.json()["current"]
    assert (current["approved"], current["approved_by_name"]) == (True, "Priya Nair")
    assert current["approval_blockers"] == []
    shown = client_as(PATIENT).get("/portal/overview")
    assert shown.json()["sentences"] == ["Your records list metformin 500 mg."]
    assert shown.json()["approved_by_name"] == "Priya Nair"
    assert shown.json()["approved_at"] == current["approved_at"]
    # Never a dropped sentence, the clinician summary's sentence, citations or emails.
    assert CANARY not in shown.text and "fact_id" not in shown.text
    assert "clinic.example" not in shown.text
    # Approving again answers the same and changes nothing.
    again = approval(client_as(CLINICIAN), attempt.id)
    assert (again.status_code, again.json()["current"]["approved_at"]) == (
        200, current["approved_at"])


def test_a_new_upload_takes_the_approval_away(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    resolve_conflicts(db)
    approval(client_as(CLINICIAN), overview(db).id)
    db.add(Document(id=9, patient_id=1, filename="new.pdf", mime_type="application/pdf",
                    storage_path="x", uploaded_by=NURSE))
    db.commit()

    current = client_as(NURSE).get("/patients/1/patient-overview").json()["current"]

    assert current["approved"] is False
    assert current["approved_by_name"] == "Priya Nair"  # who approved it is kept
    assert current["approval_blockers"] == [
        "A document was added after this overview was made."]
    assert client_as(PATIENT).get("/portal/overview").json() is None


def test_hiding_a_document_takes_the_overview_out_of_the_portal(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    resolve_conflicts(db)
    approval(client_as(CLINICIAN), overview(db).id)
    hidden = client_as(NURSE).post(f"/documents/{DISCHARGE}/portal-visibility",
                                   json={"hidden": True, "reason": "Not this patient."})
    assert hidden.status_code == 200
    assert client_as(PATIENT).get("/portal/overview").json() is None


def test_a_clinician_summarys_id_is_not_an_overview(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    resolve_conflicts(db)
    clinician_summary = db.scalars(select(Summary).where(
        Summary.audience == Audience.clinician)).one()
    response = approval(client_as(CLINICIAN), clinician_summary.id)
    assert (response.status_code, response.json()) == (404, {"detail": "No such overview."})


def test_another_patients_overview_id_is_404(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    others = Summary(patient_id=2, requested_by=CLINICIAN, audience=Audience.patient,
                     status=SummaryStatus.ready)
    db.add(others)
    db.commit()
    assert approval(client_as(CLINICIAN), others.id).status_code == 404


def test_a_nurse_reads_the_overview_but_cannot_make_or_approve_it(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    resolve_conflicts(db)
    attempt = overview(db)
    nurse = client_as(NURSE)
    assert nurse.get("/patients/1/patient-overview").status_code == 200
    assert nurse.post("/patients/1/patient-overviews").status_code == 403
    assert approval(nurse, attempt.id).status_code == 403
