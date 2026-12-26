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
from sqlalchemy.orm import Session

import app.summary
from app.auth import SESSION_COOKIE, start_session
from app.config import get_settings
from app.main import app as api
from app.summary import Audience, Summary, SummaryStatus
from app.users import User
from tests.portal_data import CANARY, CLINICIAN, PATIENT, add_record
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


def test_another_patients_overview_id_is_404(
    db: Session, client_as: Callable[[int], TestClient]
) -> None:
    others = Summary(patient_id=2, requested_by=CLINICIAN, audience=Audience.patient,
                     status=SummaryStatus.ready)
    db.add(others)
    db.commit()
    assert approval(client_as(CLINICIAN), others.id).status_code == 404
