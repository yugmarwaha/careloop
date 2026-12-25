"""Concerns (`app/concerns.py`): raising one from the portal, answering it, counting
open ones, and keeping their text away from the model. `test_portal_api.py` goes
through the portal's routes; `test_access_api.py` checks who may call each route."""

import ast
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
from app.tables import FactRow
from app.users import User
from tests.portal_data import (
    ASPIRIN,
    CLINICIAN,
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

BACKEND = Path(__file__).resolve().parents[1]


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


def test_a_concern_on_a_fact_keeps_its_document_and_is_audited(
    db: Session, patient: User
) -> None:
    concern = raise_concern(db, patient, fact_id=METFORMIN, message="  I take 850 mg.  ")

    assert (concern.patient_id, concern.document_id, concern.fact_id) == (1, DISCHARGE,
                                                                          METFORMIN)
    assert (concern.message, concern.status) == ("I take 850 mg.", ConcernStatus.open)
    assert entries(db) == [(AuditAction.concern_raised, concern.id, 1,
                            {"fact_id": METFORMIN, "document_id": DISCHARGE})]


def test_a_concern_on_a_document_has_no_fact(db: Session, patient: User) -> None:
    concern = raise_concern(db, patient, document_id=LABS, message="This is not my document.")

    assert (concern.document_id, concern.fact_id) == (LABS, None)


@pytest.mark.parametrize(
    ("item", "message", "code", "reason"),
    [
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
    ],
    ids=["neither", "both", "blank", "too long", "rejected fact", "fact on a hidden document",
         "another patient's fact", "unknown fact", "hidden document",
         "another patient's document"],
)
def test_a_refused_concern_says_why_and_saves_nothing(
    db: Session, patient: User, item: dict[str, int], message: str, code: int, reason: str
) -> None:
    with pytest.raises(ConcernRefused) as refused:
        raise_concern(db, patient, message=message, **item)

    assert (refused.value.status_code, str(refused.value)) == (code, reason)
    assert db.scalars(select(Concern)).all() == []
    assert entries(db) == []


def test_one_open_concern_per_item(db: Session, patient: User) -> None:
    raise_concern(db, patient, fact_id=METFORMIN, message="first")
    raise_concern(db, patient, document_id=DISCHARGE, message="the document, not the fact")

    for item in ({"fact_id": METFORMIN}, {"document_id": DISCHARGE}):
        with pytest.raises(ConcernRefused) as refused:
            raise_concern(db, patient, message="again", **item)
        assert refused.value.status_code == 409
        assert str(refused.value) == (
            "You already told the clinic about this. Their answer will show in Messages.")


def test_an_answered_concern_lets_the_patient_raise_another(
    db: Session, patient: User
) -> None:
    first = raise_concern(db, patient, fact_id=METFORMIN, message="first")
    answer_concern(db, user(db, NURSE), first, "We checked it.")

    second = raise_concern(db, patient, fact_id=METFORMIN, message="still wrong")

    assert second.id != first.id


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


def test_answering_saves_who_and_when_once(db: Session, patient: User) -> None:
    concern = raise_concern(db, patient, fact_id=METFORMIN, message="I take 850 mg.")
    clinician = user(db, CLINICIAN)

    answer_concern(db, clinician, concern, "  You are right; we corrected it.  ")

    assert (concern.status, concern.answer, concern.answered_by) == (
        ConcernStatus.answered, "You are right; we corrected it.", CLINICIAN)
    assert concern.answered_at is not None
    assert entries(db)[-1] == (AuditAction.concern_answered, concern.id, 1, None)
    with pytest.raises(ConcernRefused) as again:
        answer_concern(db, clinician, concern, "And again.")
    assert (again.value.status_code, str(again.value)) == (
        409, "This concern already has an answer.")


@pytest.mark.parametrize("answer", ["   ", "x" * 1001])
def test_a_blank_or_long_answer_is_refused(db: Session, patient: User, answer: str) -> None:
    concern = raise_concern(db, patient, fact_id=METFORMIN, message="hi")

    with pytest.raises(ConcernRefused) as refused:
        answer_concern(db, user(db, NURSE), concern, answer)

    assert refused.value.status_code == 422
    db.expire_all()
    assert db.get(Concern, concern.id).status is ConcernStatus.open  # type: ignore[union-attr]


def test_the_patient_list_counts_open_concerns_only(db: Session, patient: User) -> None:
    answered = raise_concern(db, patient, fact_id=METFORMIN, message="a")
    raise_concern(db, patient, fact_id=ASPIRIN, message="b")
    raise_concern(db, patient, document_id=LABS, message="c")
    answer_concern(db, user(db, NURSE), answered, "done")

    found = get_patient(db, 1)

    assert found is not None and found.open_concern_count == 2
    other = get_patient(db, 2)
    assert other is not None and other.open_concern_count == 0


def test_a_concern_outlives_its_fact(db: Session, patient: User) -> None:
    concern = raise_concern(db, patient, fact_id=ASPIRIN, message="I stopped this.")

    db.execute(delete(FactRow).where(FactRow.id == ASPIRIN))
    db.commit()
    db.expire_all()

    kept = db.get(Concern, concern.id)
    assert kept is not None
    assert (kept.fact_id, kept.document_id, kept.message) == (None, DISCHARGE,
                                                               "I stopped this.")


def test_no_module_that_calls_the_model_imports_concerns() -> None:
    """A concern's text is the patient's own; it never reaches a prompt."""
    for path in sorted((BACKEND / "app").rglob("*.py")):
        source = path.read_text()
        if ".generate(" not in source:
            continue
        imported = {
            name
            for node in ast.walk(ast.parse(source))
            if isinstance(node, ast.Import | ast.ImportFrom)
            for name in ([node.module or ""] if isinstance(node, ast.ImportFrom) else [])
            + [alias.name for alias in node.names]
        }
        assert not {"app.concerns", "concerns"} & imported, path.name


# --- the staff endpoints -----------------------------------------------------------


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


def test_a_blank_answer_through_the_api_is_422(
    db: Session, patient: User, client_as: Callable[[int], TestClient]
) -> None:
    concern = raise_concern(db, patient, fact_id=METFORMIN, message="hi")

    response = client_as(NURSE).post(f"/concerns/{concern.id}/answer", json={"answer": " "})

    assert response.json() == {"detail": "Write an answer for the patient."}
    assert response.status_code == 422
