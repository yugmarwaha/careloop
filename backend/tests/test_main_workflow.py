"""The end-to-end test of the main workflow (RT5CP2), as three people would use it.

The admin gives a clinician a patient a nurse created. The nurse uploads a synthetic
discharge summary, which the worker reads. The clinician approves, corrects and
rejects its facts and asks for a summary, which the worker writes. Then the summary,
the timeline, the evidence search and the audit log each show what was decided. A
second upload makes the summary out of date.

Everything goes through the real HTTP API with sign-in cookies, and the worker's
steps are the ones the RQ jobs run (`worker.run_reading` with `worker.read_step`, and
`summary.run_writing`). The queue is the only thing replaced: each job is run here
when the API would have queued it. The model is `FakeBackend`, replaying its recorded
answer for the document (`tests/model_responses/`) and a scripted summary, so the
test runs in CI with no credentials. The database is the unit tests' SQLite; the
smoke test (`smoke-test.sh`) covers the real PostgreSQL, Redis and worker processes.
Decision `docs/decisions/raggarwal24/009-end-to-end-test.md` says why it is built
this way.
"""

import json
import secrets
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

import app.documents
import app.summary
from app.config import get_settings
from app.main import app as api
from app.model_client import FakeBackend, ModelClient, get_model_client
from app.seed import seed_users
from app.summary import run_writing
from app.worker import read_step, run_reading
from tests.model_responses import DATA, recorded

DISCHARGE = "documents/SYN-00002/discharge_summary.pdf"
PRESCRIPTION = "documents/SYN-00002/prescription.pdf"
NURSE, CLINICIAN, ADMIN = "nokafor@clinic.example", "pnair@clinic.example", "admin@clinic.example"


@pytest.fixture
def queued(monkeypatch: pytest.MonkeyPatch) -> dict[str, list[int]]:
    """The ids the API handed to the queue, by kind, instead of a real Redis."""
    jobs: dict[str, list[int]] = {"reading": [], "summary": []}
    monkeypatch.setattr(app.documents, "enqueue_reading", jobs["reading"].append)
    monkeypatch.setattr(app.summary, "enqueue_summary", jobs["summary"].append)
    return jobs


@pytest.fixture
def offline(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Uploads go to a temporary folder, and the API's own model calls (the search
    embeds the question) use the offline embedder the reading used for the chunks."""
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MODEL_PROVIDER", "mock")
    get_settings.cache_clear()
    get_model_client.cache_clear()
    yield
    get_model_client.cache_clear()


@pytest.fixture
def sign_in(
    db: Session, client_for: Callable[[FastAPI], TestClient], offline: None
) -> Callable[[str], TestClient]:
    """`sign_in(email)` is a browser signed in as that seed user, through `/auth/login`."""
    password = secrets.token_urlsafe(16)
    seed_users(db, password)

    def browser(email: str) -> TestClient:
        client = client_for(api)
        response = client.post("/auth/login", json={"email": email, "password": password})
        assert response.status_code == 200, response.text
        return client

    return browser


def upload(nurse: TestClient, patient_id: int, path: str) -> dict[str, Any]:
    response = nurse.post(
        f"/patients/{patient_id}/documents",
        files={"file": (Path(path).name, (DATA / path).read_bytes(), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    document: dict[str, Any] = response.json()
    assert document["status"] == "queued"
    return document


def read(db: Session, document_id: int, path: str) -> None:
    """The worker's reading job, with the model's recorded answer for `path`."""
    llm = ModelClient(FakeBackend([recorded(path)]), sleep=lambda _: None)
    run_reading(db, document_id, lambda session, document: read_step(session, document, llm))


def write(db: Session, summary_id: int, *sentences: tuple[str, list[int]]) -> None:
    """The worker's summary job, with the model answering `sentences`."""
    answer = json.dumps({"sentences": [{"text": t, "fact_ids": ids} for t, ids in sentences]})
    run_writing(db, summary_id, ModelClient(FakeBackend([answer]), sleep=lambda _: None))


def test_the_main_workflow_from_upload_to_a_cited_summary(
    db: Session, sign_in: Callable[[str], TestClient], queued: dict[str, list[int]]
) -> None:
    nurse, clinician, admin = sign_in(NURSE), sign_in(CLINICIAN), sign_in(ADMIN)

    # 1. The nurse adds the patient and is assigned to it; the clinician is not yet.
    created = nurse.post("/patients", json={
        "mrn": "syn-00002", "full_name": "Monte Adrian Medhurst",
        "date_of_birth": "1977-08-08", "sex": "male",
    })
    assert created.status_code == 201, created.text
    patient_id = created.json()["id"]
    assert created.json()["mrn"] == "SYN-00002"
    assert clinician.get(f"/patients/{patient_id}").status_code == 404

    # 2. The admin gives the clinician the patient, and sees no clinical content.
    users = {u["email"]: u["id"] for u in admin.get("/admin/users").json()}
    granted = admin.post(f"/admin/patients/{patient_id}/assignments",
                         json={"user_id": users[CLINICIAN]})
    assert granted.status_code == 201, granted.text
    assert [p["id"] for p in clinician.get("/patients").json()] == [patient_id]
    assert admin.get(f"/patients/{patient_id}/facts").status_code == 403

    # 3. The nurse uploads the discharge summary; the request returns before reading.
    document = upload(nurse, patient_id, DISCHARGE)
    assert queued["reading"] == [document["id"]]
    read(db, document["id"], DISCHARGE)
    document = nurse.get(f"/documents/{document['id']}").json()
    assert document["status"] == "done"
    assert document["doc_type"] == "discharge_summary"
    assert document["fact_count"] == 12

    # 4. Every fact waits for review beside its quote and page.
    facts = clinician.get(f"/patients/{patient_id}/facts").json()
    assert len(facts) == 12
    assert {f["status"] for f in facts} <= {"pending", "unverified"}
    by_name = {f["extracted"]["name"]: f for f in facts}
    diabetes, hypertension = by_name["Diabetes mellitus type 2"], by_name["Essential hypertension"]
    glucophage, pollen = by_name["Glucophage XR"], by_name["Grass pollen"]
    assert glucophage["extracted"]["quote"].startswith("Glucophage XR 500 mg")
    assert glucophage["extracted"]["page"] == 1
    page = clinician.get(f"/documents/{document['id']}/pages/1").json()
    assert glucophage["extracted"]["quote"] in page["text"]

    # 5. A nurse reads but cannot decide; the clinician approves, corrects and rejects.
    assert nurse.post(f"/facts/{diabetes['id']}/approve", json={}).status_code == 403
    for fact in (diabetes, hypertension):
        assert clinician.post(f"/facts/{fact['id']}/approve", json={}).json()["status"] == "approved"
    corrected = clinician.post(f"/facts/{glucophage['id']}/correct", json={
        "values": {**glucophage["current"], "name": "metformin ER", "dose": 1000,
                   "frequency": "once daily"},
        "note": "Dose raised at the follow-up visit.",
    }).json()
    assert corrected["status"] == "corrected"
    assert corrected["extracted"]["dose"] == 500  # The model's reading is kept beside it
    assert corrected["current"]["dose"] == 1000
    rejected = clinician.post(f"/facts/{pollen['id']}/reject", json={"note": "Not this patient."})
    assert rejected.json()["status"] == "rejected"

    # 6. The clinician asks for a summary; the worker writes it. The model cites a rejected
    # fact once and states the old dose once: the citation check drops both sentences.
    requested = clinician.post(f"/patients/{patient_id}/summaries")
    assert requested.status_code == 202, requested.text
    assert nurse.post(f"/patients/{patient_id}/summaries").status_code == 403
    [summary_id] = queued["summary"]
    write(db, summary_id,
          ("The patient has diabetes mellitus type 2 and essential hypertension.",
           [diabetes["id"], hypertension["id"]]),
          ("They take metformin ER 1000 mg each day.", [glucophage["id"]]),
          ("They are allergic to grass pollen.", [pollen["id"]]),
          ("They take metformin 500 mg.", [glucophage["id"]]))

    # 7. Both roles read the kept sentences, each cited to its source page.
    for reader in (nurse, clinician):
        current = reader.get(f"/patients/{patient_id}/summary").json()["current"]
        assert [s["text"] for s in current["sentences"]] == [
            "The patient has diabetes mellitus type 2 and essential hypertension.",
            "They take metformin ER 1000 mg each day.",
        ]
        assert current["dropped_count"] == 2
        assert current["out_of_date"] is False
    citations = [c for s in current["sentences"] for c in s["citations"]]
    assert {(c["document_id"], c["document_filename"], c["page"]) for c in citations} == {
        (document["id"], "discharge_summary.pdf", 1)
    }

    # 8. The timeline shows the accepted facts, the correction marked, and counts the rest.
    [entry] = nurse.get(f"/patients/{patient_id}/timeline").json()
    assert entry["date"] == "2026-09-03"
    shown = {f["id"]: f for f in entry["facts"]}
    assert set(shown) == {diabetes["id"], hypertension["id"], glucophage["id"]}
    assert shown[glucophage["id"]]["corrected"] is True
    assert shown[glucophage["id"]]["values"]["dose"] == 1000
    assert entry["waiting_count"] == 8

    # 9. The evidence search finds the passage, with its document and page.
    results = nurse.post(f"/patients/{patient_id}/search",
                         json={"query": "lisinopril cough"}).json()
    assert "Lisinopril" in results[0]["text"]
    assert (results[0]["document_id"], results[0]["page"]) == (document["id"], 1)

    # 10. The audit log has one entry per action, with the clinician's note.
    log = clinician.get(f"/patients/{patient_id}/audit").json()  # newest first
    assert [e["action"] for e in reversed(log)] == [
        "patient.created", "user.assigned", "fact.approved", "fact.approved",
        "fact.corrected", "fact.rejected", "summary.generated",
    ]
    correction = next(e for e in log if e["action"] == "fact.corrected")
    assert correction["actor_name"] == "Dr. Priya Nair"
    assert "Dose raised at the follow-up visit." in json.dumps(correction["details"])

    # 11. A new upload makes the summary out of date, and says why.
    upload(nurse, patient_id, PRESCRIPTION)
    read(db, queued["reading"][-1], PRESCRIPTION)
    current = clinician.get(f"/patients/{patient_id}/summary").json()["current"]
    assert current["out_of_date"] is True
    assert "A document was added after this summary was made." in current["out_of_date_reasons"]

    # 12. Signing out ends the session.
    assert nurse.post("/auth/logout").status_code == 204
    assert nurse.get(f"/patients/{patient_id}").status_code == 401
