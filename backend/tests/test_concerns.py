"""Concerns (`app/concerns.py`): raising one from the portal, answering it, counting
open ones, and keeping their text away from the model. `test_portal_api.py` goes
through the portal's routes; `test_access_api.py` checks who may call each route."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.concerns import (
    Concern,
    ConcernRefused,
    ConcernStatus,
    answer_concern,
    raise_concern,
)
from app.main import app as api
from app.patients import get_patient
from app.users import User
from tests.portal_data import (
    ASPIRIN,
    DISCHARGE,
    GOUT,
    HIDDEN,
    LABS,
    METFORMIN,
    NURSE,
    OTHER_LDL,
    OTHERS,
    PATIENT,
    WARFARIN,
    add_record,
)


@pytest.fixture
def patient(db: Session, tmp_path: Path) -> User:
    add_record(db, tmp_path)
    user = db.get(User, PATIENT)
    assert user is not None
    return user


def user(db: Session, user_id: int) -> User:
    found = db.get(User, user_id)
    assert found is not None
    return found


def entries(db: Session) -> list[tuple[AuditAction, int, int | None, Any]]:
    return [(e.action, e.target_id, e.patient_id, e.details)
            for e in db.scalars(select(AuditEntry).order_by(AuditEntry.id))]


def test_a_refused_concern_says_why_and_saves_nothing(db: Session, patient: User) -> None:
    for item, message, code, reason in [
        ({}, "hi", 422, "Choose one item or one document."),
        ({"fact_id": METFORMIN, "document_id": DISCHARGE}, "hi", 422,
         "Choose one item or one document."),
        ({"fact_id": METFORMIN}, "   ", 422, "Write what looks wrong."),
        ({"fact_id": METFORMIN}, "x" * 1001, 422, "Write at most 1,000 characters."),
        ({"fact_id": GOUT}, "hi", 404, "We could not find that in your records."),
        ({"fact_id": WARFARIN}, "hi", 404, "We could not find that in your records."),
        ({"fact_id": OTHER_LDL}, "hi", 404, "We could not find that in your records."),
        ({"fact_id": 999}, "hi", 404, "We could not find that in your records."),
        ({"document_id": HIDDEN}, "hi", 404, "We could not find that in your records."),
        ({"document_id": OTHERS}, "hi", 404, "We could not find that in your records."),
    ]:
        with pytest.raises(ConcernRefused) as refused:
            raise_concern(db, patient, message=message, **item)

        assert (refused.value.status_code, str(refused.value)) == (code, reason)
        assert db.scalars(select(Concern)).all() == []
        assert entries(db) == []


def test_the_21st_concern_in_24_hours_is_refused(db: Session, patient: User) -> None:
    now = datetime.now(UTC)
    for n in range(20):
        db.add(Concern(patient_id=1, document_id=LABS, raised_by=PATIENT, message=f"{n}",
                       status=ConcernStatus.answered, answer="ok", answered_by=NURSE,
                       answered_at=now, created_at=now - timedelta(hours=n)))
    db.add(Concern(patient_id=1, document_id=LABS, raised_by=PATIENT, message="old",
                   status=ConcernStatus.answered, answer="ok", answered_by=NURSE,
                   answered_at=now, created_at=now - timedelta(hours=25)))
    db.commit()

    with pytest.raises(ConcernRefused) as refused:
        raise_concern(db, patient, fact_id=METFORMIN, message="one more")

    assert refused.value.status_code == 429
    # The one from 25 hours ago does not count: one fewer recent one lets it through.
    db.execute(delete(Concern).where(Concern.message == "0"))
    db.commit()
    raise_concern(db, patient, fact_id=METFORMIN, message="one more")


def test_the_patient_list_counts_open_concerns_only(db: Session, patient: User) -> None:
    answered = raise_concern(db, patient, fact_id=METFORMIN, message="a")
    raise_concern(db, patient, fact_id=ASPIRIN, message="b")
    raise_concern(db, patient, document_id=LABS, message="c")
    answer_concern(db, user(db, NURSE), answered, "done")

    found = get_patient(db, 1)

    assert found is not None and found.open_concern_count == 2
    other = get_patient(db, 2)
    assert other is not None and other.open_concern_count == 0


@pytest.fixture
def client_as(
    db: Session, patient: User, client_for: Callable[[FastAPI], TestClient]
) -> Callable[[int], TestClient]:
    def make(user_id: int) -> TestClient:
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user(db, user_id)))
        return client

    return make


def test_staff_list_open_concerns_first_and_answer_one(
    db: Session, patient: User, client_as: Callable[[int], TestClient]
) -> None:
    older = raise_concern(db, patient, fact_id=METFORMIN, message="<b>850 mg</b>")
    newer = raise_concern(db, patient, document_id=LABS, message="Not mine.")
    nurse = client_as(NURSE)

    response = nurse.post(f"/concerns/{older.id}/answer", json={"answer": "Checked."})

    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["answer"], body["answered_by_name"]) == (
        "answered", "Checked.", "Nkem Okafor")
    listed = nurse.get("/patients/1/concerns").json()
    assert [c["id"] for c in listed] == [newer.id, older.id]  # open first
    assert listed[1]["message"] == "<b>850 mg</b>"  # stored and sent back as text
    assert listed[1]["fact_name"] == "metformin"
    assert (listed[0]["fact_name"], listed[0]["document_filename"]) == (None,
                                                                        "labs_1002.pdf")
    open_only = nurse.get("/patients/1/concerns?status=open").json()
    assert [c["id"] for c in open_only] == [newer.id]
    again = nurse.post(f"/concerns/{older.id}/answer", json={"answer": "Again."})
    assert again.status_code == 409
