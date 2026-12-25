import io
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import app.documents
from app.audit import AuditAction, AuditEntry
from app.auth import SESSION_COOKIE, start_session
from app.config import get_settings
from app.documents import save_upload, visible_documents
from app.facts import TextSource
from app.main import app as api
from app.queue import JOB_TIMEOUT_SECONDS
from app.tables import (
    Document,
    DocumentPageRow,
    DocumentStatus,
    DocumentType,
    ExtractionRunRow,
    FactRow,
    Patient,
)
from app.uploads import check_upload, path_of
from app.users import PatientAssignment, Role, User

PDF = b"%PDF-1.7\n1 0 obj\n"
PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"

# Patient 1 is assigned to the nurse and the clinician; patient 2 to nobody.
NURSE, CLINICIAN, ADMIN, OTHER_NURSE = 1, 2, 3, 4


@pytest.fixture
def queued(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The document ids handed to the queue, instead of a real Redis."""
    calls: list[int] = []
    monkeypatch.setattr(app.documents, "enqueue_reading", calls.append)
    return calls


@pytest.fixture
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def client_as(
    db: Session,
    client_for: Callable[[FastAPI], TestClient],
    queued: list[int],
    upload_dir: Path,
) -> Callable[[int], TestClient]:
    """`client_as(NURSE)` is a test client signed in as that user."""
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
    db.commit()

    def make(user_id: int) -> TestClient:
        user = db.get(User, user_id)
        assert user is not None
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, start_session(db, user))
        return client

    return make


@pytest.fixture
def nurse(client_as: Callable[[int], TestClient]) -> TestClient:
    return client_as(NURSE)


def upload(
    client: TestClient, data: bytes = PDF, name: str = "labs_1020.pdf", patient_id: int = 1,
    **fields: str,
) -> dict[str, Any]:
    response = client.post(
        f"/patients/{patient_id}/documents",
        files={"file": (name, data, "application/octet-stream")},
        data=fields,
    )
    return {"status": response.status_code, "body": response.json()}


def count(db: Session) -> int:
    return db.scalar(select(func.count(Document.id))) or 0


# --- upload ----------------------------------------------------------------------


def test_save_upload_stores_the_file_and_a_queued_row_without_queueing_it(
    db: Session, client_as: Callable[[int], TestClient], queued: list[int]
) -> None:
    checked = check_upload(io.BytesIO(PDF), "labs_1020.pdf")
    document = save_upload(db, 1, checked, NURSE, DocumentType.lab_report)

    db.expire_all()  # committed: a fresh read finds it
    stored = db.get(Document, document.id)
    assert stored is not None
    assert (stored.status, stored.doc_type, stored.uploaded_by) == (
        DocumentStatus.queued, DocumentType.lab_report, NURSE)
    assert path_of(stored.storage_path).read_bytes() == PDF
    assert queued == []  # queueing is the caller's choice


def test_save_upload_deletes_the_file_when_its_row_cannot_be_saved(
    db: Session, client_as: Callable[[int], TestClient], upload_dir: Path
) -> None:
    checked = check_upload(io.BytesIO(PDF), "labs_1020.pdf")
    with pytest.raises(IntegrityError):
        save_upload(db, 99, checked, NURSE)  # no patient 99
    assert count(db) == 0
    assert [p for p in upload_dir.rglob("*") if p.is_file()] == []



def test_upload_stores_the_file_queues_it_and_answers_with_a_queued_document(
    nurse: TestClient, db: Session, queued: list[int]
) -> None:
    result = upload(nurse, PNG, "rx_northside.jpg", doc_type="prescription",
                    document_date="2026-10-02")

    assert result["status"] == 201
    body = result["body"]
    assert body["filename"] == "rx_northside.jpg"
    assert body["mime_type"] == "image/png"  # from the content, not the name
    assert body["doc_type"] == "prescription"
    assert body["document_date"] == "2026-10-02"
    assert body["status"] == "queued"
    assert body["uploaded_by_name"] == "Nkem Okafor"
    assert body["fact_count"] == 0
    assert queued == [body["id"]]
    stored = db.get(Document, body["id"])
    assert stored is not None
    assert path_of(stored.storage_path).read_bytes() == PNG


def test_type_and_date_are_optional(nurse: TestClient) -> None:
    body = upload(nurse)["body"]

    assert body["doc_type"] == "unknown"
    assert body["document_date"] is None


@pytest.mark.parametrize(
    ("data", "name", "message"),
    [
        (b"GIF89a....", "scan.pdf", "scan.pdf is not a PDF, PNG or JPG file."),
        (b"", "blank.pdf", "blank.pdf is empty."),
        (PDF + b"0" * (10 * 1024 * 1024), "big.pdf", "big.pdf is larger than 10 MB."),
    ],
    ids=["wrong content", "empty", "over 10 MB"],
)
def test_a_refused_file_says_why_and_stores_and_queues_nothing(
    nurse: TestClient, db: Session, queued: list[int], upload_dir: Path,
    data: bytes, name: str, message: str,
) -> None:
    result = upload(nurse, data, name)

    assert result == {"status": 422, "body": {"detail": message}}
    assert count(db) == 0
    assert queued == []
    assert list(upload_dir.iterdir()) == []


def test_when_the_queue_is_down_the_upload_is_kept_as_failed_for_retry(
    nurse: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(_: int) -> None:
        raise RedisConnectionError("Connection refused")

    monkeypatch.setattr(app.documents, "enqueue_reading", down)

    body = upload(nurse)["body"]

    assert body["status"] == "failed"
    assert body["failure_reason"] == (
        "labs_1020.pdf could not be queued for reading. The file is saved; try Retry."
    )


def test_each_user_may_upload_the_daily_limit_and_no_more(
    nurse: TestClient, client_as: Callable[[int], TestClient], db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("UPLOAD_LIMIT_PER_DAY", "2")
    get_settings.cache_clear()

    assert upload(nurse)["status"] == 201
    assert upload(nurse)["status"] == 201
    third = upload(nurse)

    assert third["status"] == 429
    assert third["body"]["detail"] == (
        "You have uploaded 2 documents in the last 24 hours, the most allowed. "
        "Try again later."
    )
    assert count(db) == 2
    # The limit is per user: the clinician on the same patient still can.
    assert upload(client_as(CLINICIAN))["status"] == 201


def test_uploads_older_than_24_hours_do_not_count(
    nurse: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("UPLOAD_LIMIT_PER_DAY", "1")
    get_settings.cache_clear()
    first = upload(nurse)["body"]
    stored = db.get(Document, first["id"])
    assert stored is not None
    stored.created_at = datetime.now(UTC) - timedelta(hours=25)
    db.commit()

    assert upload(nurse)["status"] == 201


# --- access ----------------------------------------------------------------------


# --- list and get ----------------------------------------------------------------


def test_the_list_holds_only_this_patients_documents_newest_first(
    nurse: TestClient, client_as: Callable[[int], TestClient]
) -> None:
    first = upload(nurse, name="a.pdf")["body"]["id"]
    second = upload(client_as(CLINICIAN), name="b.pdf")["body"]["id"]
    upload(client_as(OTHER_NURSE), patient_id=2)

    rows = nurse.get("/patients/1/documents").json()

    assert [row["id"] for row in rows] == [second, first]
    assert [row["uploaded_by_name"] for row in rows] == ["Priya Nair", "Nkem Okafor"]


def test_get_shows_the_status_reason_and_fact_count(nurse: TestClient, db: Session) -> None:
    document_id = upload(nurse)["body"]["id"]
    db.add(ExtractionRunRow(id=1, document_id=document_id, model_name="m",
                            prompt_version="v1"))
    db.flush()
    for _ in range(3):
        db.add(FactRow(run_id=1, document_id=document_id, patient_id=1,
                       extracted={}))
    stored = db.get(Document, document_id)
    assert stored is not None
    stored.status = DocumentStatus.done
    db.commit()

    body = nurse.get(f"/documents/{document_id}").json()

    assert body["status"] == "done"
    assert body["fact_count"] == 3
    assert nurse.get("/patients/1/documents").json()[0]["fact_count"] == 3


# --- download --------------------------------------------------------------------


def test_download_returns_the_original_file_with_its_checked_type(nurse: TestClient) -> None:
    document_id = upload(nurse, PNG, "rx.png")["body"]["id"]

    response = nurse.get(f"/documents/{document_id}/file")

    assert response.status_code == 200
    assert response.content == PNG
    assert response.headers["content-type"] == "image/png"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert 'filename="rx.png"' in response.headers["content-disposition"]


def test_download_of_a_missing_file_is_a_404(nurse: TestClient, db: Session) -> None:
    document_id = upload(nurse)["body"]["id"]
    stored = db.get(Document, document_id)
    assert stored is not None
    path_of(stored.storage_path).unlink()

    response = nurse.get(f"/documents/{document_id}/file")

    assert response.status_code == 404
    assert response.json() == {"detail": "The file for this document is missing."}


# --- page text -------------------------------------------------------------------


def add_page(db: Session, document_id: int, page: int, text: str,
             source: TextSource = TextSource.pdf_text) -> None:
    db.add(DocumentPageRow(document_id=document_id, page=page, text=text, source=source))
    db.commit()


def test_page_returns_the_text_the_evidence_check_read(nurse: TestClient, db: Session) -> None:
    document_id = upload(nurse)["body"]["id"]
    add_page(db, document_id, 1, "Potassium 4.3 mmol/L")
    add_page(db, document_id, 2, "<b>Allergies:</b> Penicillin (rash)", TextSource.transcription)

    response = nurse.get(f"/documents/{document_id}/pages/2")

    assert response.status_code == 200
    # Exactly as stored: the screen escapes it, so the API never rewrites it.
    assert response.json() == {
        "page": 2, "text": "<b>Allergies:</b> Penicillin (rash)", "source": "transcription",
    }


def test_a_page_never_read_is_a_404(nurse: TestClient, db: Session) -> None:
    document_id = upload(nurse)["body"]["id"]
    assert nurse.get(f"/documents/{document_id}/pages/1").status_code == 404
    add_page(db, document_id, 1, "Potassium 4.3 mmol/L")

    response = nurse.get(f"/documents/{document_id}/pages/2")

    assert response.status_code == 404
    assert response.json() == {"detail": "This page has no text to show."}


# --- retry -----------------------------------------------------------------------


def set_status(db: Session, document_id: int, new: DocumentStatus,
               updated_ago: timedelta = timedelta(0)) -> None:
    stored = db.get(Document, document_id)
    assert stored is not None
    stored.status = new
    stored.failure_reason = "labs_1020.pdf could not be read." if new == "failed" else None
    db.commit()
    stored.updated_at = datetime.now(UTC) - updated_ago
    db.commit()


def test_retry_queues_a_failed_document_again_without_a_new_upload(
    nurse: TestClient, db: Session, queued: list[int]
) -> None:
    document_id = upload(nurse)["body"]["id"]
    set_status(db, document_id, DocumentStatus.failed)

    response = nurse.post(f"/documents/{document_id}/retry")

    assert response.status_code == 200
    assert response.json()["status"] == "queued"
    assert response.json()["failure_reason"] is None
    assert queued == [document_id, document_id]
    assert count(db) == 1


@pytest.mark.parametrize("stuck", [DocumentStatus.queued, DocumentStatus.reading],
                         ids=["job lost from the queue", "worker died mid-read"])
def test_retry_frees_a_document_stuck_past_the_job_timeout(
    nurse: TestClient, db: Session, queued: list[int], stuck: DocumentStatus
) -> None:
    document_id = upload(nurse)["body"]["id"]
    set_status(db, document_id, stuck,
               updated_ago=timedelta(seconds=JOB_TIMEOUT_SECONDS + 60))

    assert nurse.post(f"/documents/{document_id}/retry").json()["status"] == "queued"


@pytest.mark.parametrize("current", [DocumentStatus.queued, DocumentStatus.reading,
                                     DocumentStatus.done])
def test_retry_refuses_a_document_that_has_not_failed(
    nurse: TestClient, db: Session, queued: list[int], current: DocumentStatus
) -> None:
    document_id = upload(nurse)["body"]["id"]
    set_status(db, document_id, current)

    response = nurse.post(f"/documents/{document_id}/retry")

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Only a Failed document, or one waiting for over 10 minutes, can be retried."
    }
    assert queued == [document_id]  # only the upload queued it


def test_a_second_retry_does_not_queue_it_twice(
    nurse: TestClient, db: Session, queued: list[int]
) -> None:
    document_id = upload(nurse)["body"]["id"]
    set_status(db, document_id, DocumentStatus.failed)

    assert nurse.post(f"/documents/{document_id}/retry").status_code == 200
    assert nurse.post(f"/documents/{document_id}/retry").status_code == 409
    assert queued == [document_id, document_id]


# --- hiding a document from the patient portal ------------------------------------

HIDE = {"hidden": True, "reason": "  Filed under the wrong patient.  "}


def _audit(db: Session) -> list[tuple[AuditAction, int, int | None, Any]]:
    return [(e.action, e.target_id, e.patient_id, e.details)
            for e in db.scalars(select(AuditEntry).order_by(AuditEntry.id))]


def test_a_nurse_hides_a_document_with_a_reason_saved_with_its_audit_entry(
    nurse: TestClient, db: Session
) -> None:
    document_id = upload(nurse)["body"]["id"]
    updated_at = nurse.get(f"/documents/{document_id}").json()["updated_at"]

    response = nurse.post(f"/documents/{document_id}/portal-visibility", json=HIDE)

    assert response.status_code == 200
    body = response.json()
    assert body["portal_hidden_by_name"] == "Nkem Okafor"
    assert body["portal_hidden_reason"] == "Filed under the wrong patient."  # trimmed
    assert body["portal_hidden_at"] is not None
    # Retry reads updated_at as when the worker last touched the document.
    assert body["updated_at"] == updated_at
    assert _audit(db) == [(AuditAction.document_hidden_from_portal, document_id, 1,
                           {"reason": "Filed under the wrong patient."})]
    listed = nurse.get("/patients/1/documents").json()[0]
    assert listed["portal_hidden_reason"] == "Filed under the wrong patient."


def test_showing_a_hidden_document_clears_who_and_why(
    client_as: Callable[[int], TestClient], db: Session
) -> None:
    nurse, clinician = client_as(NURSE), client_as(CLINICIAN)
    document_id = upload(nurse)["body"]["id"]
    nurse.post(f"/documents/{document_id}/portal-visibility", json=HIDE)

    response = clinician.post(f"/documents/{document_id}/portal-visibility",
                              json={"hidden": False})

    assert response.status_code == 200
    body = response.json()
    assert (body["portal_hidden_at"], body["portal_hidden_by_name"],
            body["portal_hidden_reason"]) == (None, None, None)
    assert [a for a, *_ in _audit(db)] == [AuditAction.document_hidden_from_portal,
                                           AuditAction.document_shown_in_portal]
    assert _audit(db)[1][1:] == (document_id, 1, None)


@pytest.mark.parametrize(
    ("first", "then", "code", "message"),
    [
        (HIDE, HIDE, 409, "This document is already hidden from the patient's portal."),
        (None, {"hidden": False}, 409,
         "This document is already shown in the patient's portal."),
        (None, {"hidden": True}, 422, "Write why the patient should not see this document."),
        (None, {"hidden": True, "reason": "   "}, 422,
         "Write why the patient should not see this document."),
        (None, {"hidden": True, "reason": "x" * 1001}, 422,
         "The reason can have at most 1,000 characters."),
    ],
    ids=["hide twice", "show a shown one", "no reason", "blank reason", "long reason"],
)
def test_a_refused_visibility_change_says_why_and_saves_nothing(
    nurse: TestClient, db: Session, first: dict[str, Any] | None, then: dict[str, Any],
    code: int, message: str,
) -> None:
    document_id = upload(nurse)["body"]["id"]
    if first is not None:
        nurse.post(f"/documents/{document_id}/portal-visibility", json=first)
    before = (nurse.get(f"/documents/{document_id}").json(), _audit(db))

    response = nurse.post(f"/documents/{document_id}/portal-visibility", json=then)

    assert response.status_code == code
    assert response.json() == {"detail": message}
    assert (nurse.get(f"/documents/{document_id}").json(), _audit(db)) == before



def test_visible_documents_leaves_out_hidden_ones_and_other_patients(
    client_as: Callable[[int], TestClient], db: Session
) -> None:
    nurse = client_as(NURSE)
    shown = upload(nurse, name="shown.pdf")["body"]["id"]
    hidden = upload(nurse, name="hidden.pdf")["body"]["id"]
    db.add(PatientAssignment(user_id=NURSE, patient_id=2))
    db.commit()
    upload(nurse, name="other.pdf", patient_id=2)
    nurse.post(f"/documents/{hidden}/portal-visibility", json=HIDE)

    ids = db.scalars(visible_documents(1).with_only_columns(Document.id)).all()

    assert ids == [shown]


@pytest.mark.parametrize(
    "columns",
    [{"portal_hidden_at": datetime(2026, 12, 5, tzinfo=UTC)},
     {"portal_hidden_by": NURSE},
     {"portal_hidden_reason": "why"},
     {"portal_hidden_at": datetime(2026, 12, 5, tzinfo=UTC), "portal_hidden_by": NURSE}],
    ids=["when only", "who only", "why only", "no why"],
)
def test_the_database_keeps_when_who_and_why_together(
    nurse: TestClient, db: Session, columns: dict[str, Any]
) -> None:
    document = db.get(Document, upload(nurse)["body"]["id"])
    assert document is not None
    for name, value in columns.items():
        setattr(document, name, value)

    with pytest.raises(IntegrityError):
        db.commit()
