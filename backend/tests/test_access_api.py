"""Access to every route of the app at once (ST8CP2, decision sbhargava24/015).

The routes come from the app itself, so a new route is checked the day it is added:
`test_every_route_has_an_access_class` fails until it is put in one of the classes
below. A route that names a patient, a document, a fact or a conflict must be in `PATIENT_ROUTES`,
with a request that the assigned clinician may send. Each such request is then sent by
staff without an assignment, by an admin, by the assigned nurse when the route is
clinician-only, and with ids that do not exist, and must fail, show no clinical text and
change nothing. The assigned clinician sending the same request must succeed, so a
refusal is the guard's doing and not a missing row. The patient's own portal account
gets 403 on every one of them, and on every staff and admin route: a patient reads
their record only through `/portal` (decision raggarwal24/015). Every `/portal` route
is the other way round: the patient's own account gets it, and staff and admins 403.

This file is where access is tested. A feature's own tests check what its routes do
for the users allowed to call them, not who is refused (decision dgupta57/032).

Every clinical text below holds `CANARY`. Patient names and MRNs are not clinical
content: the admin screens show them to manage assignments (decision sbhargava24/008).
"""

import re
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.documents
import app.search
import app.summary
from app.auth import SESSION_COOKIE, start_session
from app.chunks import DocumentChunkRow
from app.concerns import Concern
from app.config import get_settings
from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.database import Base, get_db
from app.fact_review import approve, current_values
from app.facts import ExtractedFact, Fact, FactKind, FactStatus, TextSource
from app.main import app as api
from app.model_client import FakeBackend, HashEmbedder, ModelClient
from app.summary import (
    Audience,
    Summary,
    SummarySentence,
    SummaryStatus,
    facts_for,
    facts_hash,
)
from app.tables import (
    Document,
    DocumentPageRow,
    DocumentStatus,
    ExtractionRunRow,
    FactRow,
    Patient,
)
from app.users import PatientAssignment, Role, User

CANARY = "CANARY"
NURSE, CLINICIAN, ADMIN, OTHER_NURSE, OTHER_CLINICIAN, PATIENT = 1, 2, 3, 4, 5, 6
# The patient every request names, and the ids of its document, page, fact, conflict,
# concern and patient overview.
IDS = {"patient_id": 1, "document_id": 1, "page": 1, "fact_id": 1, "conflict_id": 1,
       "concern_id": 1, "overview_id": 1}
PDF = b"%PDF-1.4\n% a synthetic test file\n"

# Who may call each route that names no patient.
# Logging out answers 204 even when signed out, so the button always works.
PUBLIC = {("POST", "/auth/login"), ("POST", "/auth/logout"), ("GET", "/health")}
SIGNED_IN = {("GET", "/auth/me"), ("POST", "/auth/password")}  # any role, the patient too
STAFF = {("POST", "/patients"), ("GET", "/patients")}  # a nurse's or clinician's own list


def admin_only(method: str, path: str) -> bool:
    return path.startswith("/admin/") or path == "/audit"


def portal_only(method: str, path: str) -> bool:
    """A patient's own portal: the patient id comes from the session, never the path,
    so a `{document_id}` here is checked against the signed-in patient."""
    return path.startswith("/portal/")


def corrected_values() -> dict[str, Any]:
    values = current_values(Fact(id=1, run_id=1, document_id=1, patient_id=1,
                                 status=FactStatus.pending, extracted=METFORMIN))
    return values.model_copy(update={"dose": 850}).model_dump(mode="json")


# Each patient route, with the request the assigned clinician sends to it.
PATIENT_ROUTES: dict[tuple[str, str], dict[str, Any]] = {
    ("GET", "/patients/{patient_id}"): {},
    ("GET", "/patients/{patient_id}/documents"): {},
    ("POST", "/patients/{patient_id}/documents"): {
        "files": {"file": ("CANARY-referral.pdf", PDF, "application/pdf")}},
    ("GET", "/documents/{document_id}"): {},
    ("GET", "/documents/{document_id}/file"): {},
    ("GET", "/documents/{document_id}/pages/{page}"): {},
    ("POST", "/documents/{document_id}/retry"): {},
    ("POST", "/documents/{document_id}/portal-visibility"): {
        "json": {"hidden": True, "reason": "CANARY filed under the wrong patient"}},
    ("GET", "/patients/{patient_id}/audit"): {},
    ("GET", "/patients/{patient_id}/facts"): {},
    ("GET", "/facts/{fact_id}"): {},
    ("POST", "/facts/{fact_id}/approve"): {"json": {"note": "CANARY looks right"}},
    ("POST", "/facts/{fact_id}/correct"): {
        "json": {"note": "CANARY dose was misread", "values": "corrected"}},
    ("POST", "/facts/{fact_id}/reject"): {"json": {"note": "CANARY not this patient"}},
    # Only a decided fact can be reopened (undone): fact 2 is approved.
    ("POST", "/facts/{fact_id}/reopen"): {
        "json": {"note": "CANARY undo"}, "ids": {"fact_id": 2}},
    ("GET", "/patients/{patient_id}/conflicts"): {},
    ("POST", "/conflicts/{conflict_id}/resolve"): {"json": {"note": "CANARY kept 500 mg"}},
    ("POST", "/conflicts/{conflict_id}/dismiss"): {"json": {"note": "CANARY not a conflict"}},
    # Only a decided conflict can be reopened: conflict 2 is dismissed.
    ("POST", "/conflicts/{conflict_id}/reopen"): {
        "json": {"note": "CANARY it is the same drug"}, "ids": {"conflict_id": 2}},
    ("GET", "/patients/{patient_id}/summary"): {},
    ("POST", "/patients/{patient_id}/summaries"): {},
    ("GET", "/patients/{patient_id}/patient-overview"): {},
    ("POST", "/patients/{patient_id}/patient-overviews"): {},
    # Overview 1 is approved and current, so approving it again succeeds and changes
    # nothing, even with conflict 1 open; any other approval would be blocked by it.
    ("POST", "/patients/{patient_id}/patient-overviews/{overview_id}/approval"): {},
    ("GET", "/patients/{patient_id}/timeline"): {},
    ("POST", "/patients/{patient_id}/search"): {"json": {"query": "metformin twice daily"}},
    ("GET", "/patients/{patient_id}/concerns"): {},
    ("POST", "/concerns/{concern_id}/answer"): {"json": {"answer": "CANARY we checked it"}},
}

# The body each portal route needs, where it needs one: the patient's own concern about
# fact 2, which has none open yet.
PORTAL_REQUESTS: dict[tuple[str, str], dict[str, Any]] = {
    ("POST", "/portal/concerns"): {"json": {"fact_id": 2, "message": "Is this mine?"}},
}

# The patient routes that only a clinician may call: deciding what is true of a patient.
# Nurses read and upload; the assigned nurse gets 403 on these (docs/specs/access.md).
CLINICIAN_ONLY = {
    ("POST", "/facts/{fact_id}/approve"), ("POST", "/facts/{fact_id}/correct"),
    ("POST", "/facts/{fact_id}/reject"), ("POST", "/facts/{fact_id}/reopen"),
    ("POST", "/conflicts/{conflict_id}/resolve"), ("POST", "/conflicts/{conflict_id}/dismiss"),
    ("POST", "/conflicts/{conflict_id}/reopen"), ("POST", "/patients/{patient_id}/summaries"),
    ("POST", "/patients/{patient_id}/patient-overviews"),
    ("POST", "/patients/{patient_id}/patient-overviews/{overview_id}/approval"),
}

METFORMIN = ExtractedFact(
    kind=FactKind.medication, name="metformin CANARY", dose=500, dose_unit_text="mg",
    frequency="BID", route="oral", quote="CANARY Metformin 500 mg twice daily",
    page=1, confidence=0.98,
)
PENICILLIN = ExtractedFact(
    kind=FactKind.allergy, name="penicillin CANARY", reaction="rash",
    quote="CANARY Penicillin (rash)", page=1, confidence=0.97,
)


def api_routes() -> set[tuple[str, str]]:
    return {(method.upper(), path)
            for path, operations in api.openapi()["paths"].items()
            for method in operations}


def names_a_patient(path: str) -> bool:
    return bool(re.search(r"\{(patient_id|document_id|fact_id|conflict_id|concern_id)\}",
                          path))


@pytest.fixture(autouse=True)
def no_jobs(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[None]:
    """Uploads go to a temporary folder, queued jobs are dropped, not sent, and a search
    embeds its query with the offline fake instead of calling OpenAI."""
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    get_settings.cache_clear()
    monkeypatch.setattr(app.documents, "enqueue_reading", lambda _: None)
    monkeypatch.setattr(app.summary, "enqueue_summary", lambda _: None)
    search_client = ModelClient(FakeBackend(), embedder=HashEmbedder())
    monkeypatch.setattr(app.search, "get_model_client", lambda: search_client)
    yield


@pytest.fixture
def client_as(
    db: Session, client_for: Callable[[FastAPI], TestClient], tmp_path: Path
) -> Callable[[int], TestClient]:
    return seed_record(db, client_for, tmp_path)


def seed_record(
    db: Session, client_for: Callable[[FastAPI], TestClient], tmp_path: Path
) -> Callable[[int], TestClient]:
    """`client_as(user)` is a test client signed in as that user. Patient 1, assigned
    to the nurse and the clinician, has a failed PDF on disk with one page of text, a
    pending fact (1) and an approved one (2) whose review note is in the audit log.
    The other nurse and clinician are assigned only to patient 2. The admin is assigned
    to patient 1 too, as a nurse later made admin would be, so only the role check
    stands between the admin and the record. Conflict 1, open, is a C2 between the two
    facts, added after the approval, whose rule run would delete an open conflict it
    does not find. Conflict 2, a C4 on fact 1, is dismissed. The patient user is
    patient 1's own portal account, and concern 1, open, is theirs about fact 1.
    Overview 1 is patient 1's, approved and current; conflict 1 keeps it out of the
    portal."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        *[User(id=user_id, email=f"user{user_id}@clinic.example", full_name=f"User {user_id}",
               role=role, password_hash="x")
          for user_id, role in [(NURSE, Role.nurse), (CLINICIAN, Role.clinician),
                                (ADMIN, Role.admin), (OTHER_NURSE, Role.nurse),
                                (OTHER_CLINICIAN, Role.clinician)]],
        User(id=PATIENT, email="syn-00412@patient.example", full_name="Daniel Reyes",
             role=Role.patient, password_hash="x", patient_id=1),
    ])
    db.flush()
    db.add_all([PatientAssignment(user_id=NURSE, patient_id=1),
                PatientAssignment(user_id=CLINICIAN, patient_id=1),
                PatientAssignment(user_id=ADMIN, patient_id=1),
                PatientAssignment(user_id=OTHER_NURSE, patient_id=2),
                PatientAssignment(user_id=OTHER_CLINICIAN, patient_id=2)])
    (tmp_path / "1").mkdir()
    (tmp_path / "1" / "CANARY-discharge.pdf").write_bytes(PDF)
    db.add(Document(id=1, patient_id=1, filename="CANARY-discharge.pdf",
                    mime_type="application/pdf", storage_path="1/CANARY-discharge.pdf",
                    uploaded_by=NURSE, status=DocumentStatus.failed,
                    failure_reason="CANARY could not be read."))
    db.flush()
    db.add_all([ExtractionRunRow(id=1, document_id=1, model_name="m", prompt_version="v1"),
                DocumentPageRow(document_id=1, page=1, source=TextSource.pdf_text,
                                text="CANARY Metformin 500 mg twice daily. Penicillin (rash).")])
    db.flush()
    chunk = "CANARY Metformin 500 mg twice daily."
    db.add(DocumentChunkRow(patient_id=1, document_id=1, page=1, position=0, text=chunk,
                            embedding=HashEmbedder()(chunk, "document")))
    db.flush()
    for fact_id, extracted in [(1, METFORMIN), (2, PENICILLIN)]:
        db.add(FactRow.from_fact(Fact(id=fact_id, run_id=1, document_id=1, patient_id=1,
                                      status=FactStatus.pending, extracted=extracted)))
    db.flush()
    clinician, fact_2 = db.get(User, CLINICIAN), db.get(FactRow, 2)
    assert clinician is not None and fact_2 is not None
    approve(db, clinician, fact_2, note="CANARY confirmed with the patient")
    db.add(Conflict(id=1, patient_id=1, rule=ConflictRule.c2, fact_a_id=1, fact_b_id=2,
                    reasons=["CANARY allergy to a drug in use"]))
    db.add(Conflict(id=2, patient_id=1, rule=ConflictRule.c4, fact_a_id=1,
                    reasons=["CANARY missing: route"], status=ConflictStatus.dismissed,
                    note="CANARY route is on the label", decided_by=CLINICIAN,
                    decided_at=datetime(2026, 11, 30, tzinfo=UTC)))
    db.add(Concern(id=1, patient_id=1, document_id=1, fact_id=1, raised_by=PATIENT,
                   message="CANARY the dose looks wrong"))
    db.flush()
    db.add(Summary(id=1, patient_id=1, requested_by=CLINICIAN, audience=Audience.patient,
                   status=SummaryStatus.ready, last_document_id=1,
                   facts_hash=facts_hash(facts_for(db, 1, Audience.patient)),
                   approved_by=CLINICIAN, approved_at=datetime(2026, 12, 1, tzinfo=UTC)))
    db.flush()
    db.add(SummarySentence(summary_id=1, position=0, text="CANARY your records list it.",
                           fact_ids=[2], kept=True))
    db.commit()

    def make(user_id: int) -> TestClient:
        user = db.get(User, user_id)
        assert user is not None
        token = start_session(db, user)
        client = client_for(api)
        client.cookies.set(SESSION_COOKIE, token)
        return client

    return make


def send(client: TestClient, route: tuple[str, str], *, unknown: bool = False) -> Any:
    """Sends the route's request; with `unknown`, every id in its path is one that
    does not exist."""
    method, path = route
    request = dict(PATIENT_ROUTES[route])
    ids = {**IDS, **request.pop("ids", {})}
    if unknown:
        ids = dict.fromkeys(ids, 99)
    if request.get("json", {}).get("values") == "corrected":
        request["json"] = {**request["json"], "values": corrected_values()}
    return client.request(method, path.format(**ids), **request)


def snapshot(db: Session, uploads: Path) -> list[Any]:
    """Every row of every table, and every stored file: what a request could change."""
    db.expire_all()
    rows = [sorted(map(tuple, db.execute(select(table)).all()), key=repr)
            for table in Base.metadata.sorted_tables if table.name != "user_sessions"]
    return [rows, sorted(str(p.relative_to(uploads)) for p in uploads.rglob("*"))]


def test_every_route_has_an_access_class() -> None:
    routes = api_routes()
    unclassed = {r for r in routes
                 if r not in PUBLIC | SIGNED_IN | STAFF and r not in PATIENT_ROUTES
                 and not admin_only(*r) and not portal_only(*r)}
    assert not unclassed, f"Say who may call these routes, in this file: {sorted(unclassed)}"
    # A route that names a patient must have the patient checks below, not a looser class.
    loose = {r for r in routes - set(PATIENT_ROUTES) if names_a_patient(r[1])
             and not admin_only(*r) and not portal_only(*r)}
    assert not loose, f"These routes name a patient but are not in PATIENT_ROUTES: {loose}"
    assert set(PATIENT_ROUTES) <= routes, "PATIENT_ROUTES lists a route the app lacks."


def test_patient_routes_refuse_anyone_not_assigned_and_change_nothing(
    fresh_db: Callable[[], AbstractContextManager[Session]],
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The successful request can change the record, so give each route its own copy.
    for index, route in enumerate(sorted(PATIENT_ROUTES)):
        uploads = tmp_path / str(index)
        uploads.mkdir()
        monkeypatch.setenv("UPLOAD_DIR", str(uploads))
        get_settings.cache_clear()
        with fresh_db() as db:
            def client_for(app: FastAPI) -> TestClient:
                app.dependency_overrides[get_db] = lambda: db
                return TestClient(app, base_url="https://testserver")

            check_patient_route(route, seed_record(db, client_for, uploads), db, uploads)


def check_patient_route(
    route: tuple[str, str], client_as: Callable[[int], TestClient], db: Session,
    tmp_path: Path,
) -> None:
    before = snapshot(db, tmp_path)
    refusals = [(OTHER_CLINICIAN, {404}, False), (OTHER_NURSE, {403, 404}, False),
                (ADMIN, {403}, False), (CLINICIAN, {404}, True), (ADMIN, {403}, True),
                (PATIENT, {403}, False), (PATIENT, {403}, True)]
    if route in CLINICIAN_ONLY:
        refusals.append((NURSE, {403}, False))

    for user_id, allowed, unknown in refusals:
        response = send(client_as(user_id), route, unknown=unknown)
        # 404 for staff, the same as a patient that does not exist, so ids cannot be
        # probed. An admin always gets 403, even for an id that does not exist: admins
        # never open patient records, so there is nothing to probe
        # (docs/specs/access.md, Patient access: admin). A nurse gets the role check's 403 on a clinician-only
        # route, assigned or not. The patient's own portal account gets 403 too, even
        # on their own record: staff routes carry review notes and AI values.
        who = (route, user_id, "unknown ids" if unknown else "")
        assert response.status_code in allowed, (*who, response.status_code, response.text)
        assert CANARY not in response.text, (*who, response.text)
        assert snapshot(db, tmp_path) == before, f"{who} changed something"
    # An id you may not see answers exactly like one that does not exist.
    assert (send(client_as(OTHER_CLINICIAN), route).json()
            == send(client_as(CLINICIAN), route, unknown=True).json())

    allowed_response = send(client_as(CLINICIAN), route)
    assert allowed_response.is_success, (route, allowed_response.text)  # the refusals were the guard


def test_staff_get_403_on_admin_routes_and_an_admin_on_staff_routes(
    client_as: Callable[[int], TestClient], db: Session, tmp_path: Path,
) -> None:
    before = snapshot(db, tmp_path)
    refusals = [(user_id, route) for user_id in (NURSE, CLINICIAN)
                for route in sorted(r for r in api_routes() if admin_only(*r))]
    refusals += [(ADMIN, route) for route in sorted(STAFF)]

    for user_id, (method, path) in refusals:
        response = client_as(user_id).request(
            method, path.format(**IDS, user_id=NURSE),
            json={"mrn": "SYN-00999", "full_name": "New Patient", "user_id": NURSE})
        assert response.status_code == 403, (user_id, method, path, response.text)
    assert snapshot(db, tmp_path) == before


def test_a_patient_gets_403_on_every_staff_and_admin_route(
    client_as: Callable[[int], TestClient], db: Session, tmp_path: Path,
) -> None:
    patient = client_as(PATIENT)
    before = snapshot(db, tmp_path)
    routes = sorted(r for r in api_routes() if r in STAFF or admin_only(*r))
    assert ("GET", "/patients") in routes and ("GET", "/audit") in routes

    for method, path in routes:
        response = patient.request(method, path.format(**IDS, user_id=NURSE), json={})
        assert response.status_code == 403, (method, path, response.status_code)
        assert CANARY not in response.text, (method, path, response.text)
    assert snapshot(db, tmp_path) == before
    # Signed in all the same: the session works, the role is what is refused.
    assert patient.get("/auth/me").json()["role"] == "patient"
    # Their own record through a staff route gets the plain words, not a 404.
    assert patient.get("/patients/1").json() == {"detail": "This page is for clinic staff."}


def test_a_portal_route_is_the_patients_own_and_refuses_staff_and_admins(
    client_as: Callable[[int], TestClient], db: Session, tmp_path: Path,
) -> None:
    routes = sorted(r for r in api_routes() if portal_only(*r))
    assert ("GET", "/portal/record") in routes
    before = snapshot(db, tmp_path)

    for user_id in (NURSE, CLINICIAN, ADMIN):
        client = client_as(user_id)
        for method, path in routes:
            response = client.request(method, path.format(**IDS),
                                      **PORTAL_REQUESTS.get((method, path), {}))
            assert response.status_code == 403, (user_id, path, response.status_code)
            assert CANARY not in response.text
    assert snapshot(db, tmp_path) == before

    patient = client_as(PATIENT)
    for method, path in routes:  # the refusals were the guard: the patient gets each
        response = patient.request(method, path.format(**IDS),
                                   **PORTAL_REQUESTS.get((method, path), {}))
        assert response.is_success, (path, response.text)


def test_unauthenticated_requests_get_401_on_every_route_but_the_public_ones(
    client_as: Callable[[int], TestClient], client_for: Callable[[FastAPI], TestClient],
) -> None:
    client_as(CLINICIAN)  # adds the data
    anonymous = client_for(api)
    for method, path in sorted(api_routes() - PUBLIC):
        response = anonymous.request(method, path.format(**IDS, user_id=NURSE))
        assert response.status_code == 401, (method, path, response.status_code)
        assert CANARY not in response.text


def test_no_admin_screen_shows_clinical_content(client_as: Callable[[int], TestClient]) -> None:
    admin = client_as(ADMIN)
    reads = sorted(r for r in api_routes() if r[0] == "GET" and admin_only(*r))
    assert reads  # the admin has screens to check

    for _, path in reads:
        response = admin.get(path.format(**IDS))
        assert response.status_code == 200, (path, response.text)
        assert CANARY not in response.text, (path, response.text)
    # The admin's audit view still says what happened to whom, without the details.
    entries = admin.get("/audit").json()
    assert [(e["action"], e["patient_mrn"]) for e in entries] == [("fact.approved", "SYN-00412")]
    # Only an admin's change to a user names its target; a fact's target stays hidden.
    assert [e["user_name"] for e in entries] == [None]
