"""Put the eight synthetic patients and their 24 documents into a running CareLoop,
through its public API, give each patient a portal account, and wait until the worker
has read the documents.

    BASE_URL=http://localhost:8080/api .venv/bin/python seed_app.py

The seed password comes from the environment: export `SEED_PASSWORD` before you run it.
Run `python -m app.seed` on the same database first: this signs in as the seed users
and uses that password (`SEED_PASSWORD`, from the environment only, never an argument).
`BASE_URL` is where the API answers, `/api` included; it defaults to the local stack.

Going through the API, not the database, means every document takes the path a real
upload takes: the type and size check, the upload limit, the audit entry and the
worker's reading with whichever model the server runs (decision dgupta57/027).

Each patient's portal account (decision raggarwal24/015) signs in as
`<mrn>@patient.example` (`portal_email`, at a domain reserved for examples) with the
seed password, and reads only that patient's record through `/portal`. A seed password
under 12 characters gets no portal accounts, with a line that says so.

Running it again is safe. A patient whose MRN is taken is looked up by the admin, not
created, so it works when someone else made the patient. An assignment that exists
already counts as done, and so does a portal account the patient already has, active
or deactivated. A document is not uploaded again when the patient already has
a file with the same bytes, under any name and in any status; a Failed one is reported,
and Retry on the Documents tab reads it again.

Exits with 1 if any of the seeded documents ends Failed or is still being read when
the wait runs out.
"""

import hashlib
import json
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

DATA_DIR = Path(__file__).resolve().parent
LOCAL_API = "http://localhost:8080/api"

# The seed users this signs in as, from `SEED_USERS` in backend/app/seed.py (a test
# checks they match). The nurse creates the patients and uploads; the admin finds
# patients by MRN and assigns the nurse and the clinician to each.
NURSE = "nokafor@clinic.example"
CLINICIAN = "pnair@clinic.example"
ADMIN = "admin@clinic.example"

SESSION_COOKIE = "careloop_session"  # backend/app/auth.py
PORTAL_DOMAIN = "patient.example"  # reserved for examples, like clinic.example
# The shortest password the backend takes for a new user (auth.PASSWORD_MIN_LENGTH). The
# seed users take any SEED_PASSWORD, so a shorter one seeds them but no portal account.
PASSWORD_MIN_LENGTH = 12
SHORT_PASSWORD = (
    f"SEED_PASSWORD has fewer than {PASSWORD_MIN_LENGTH} characters, which a portal "
    "account needs, so no patient gets one. Seed with a longer password to add them."
)
STILL_READING = {"queued", "reading"}

# The model on the VM reads the 24 documents one after another, about half a minute each.
WAIT_SECONDS = 30 * 60
POLL_SECONDS = 5

_MIME_TYPES = {".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg"}


class SeedFailed(Exception):
    """The seed cannot go on. `str(error)` says why and what to do."""


@dataclass(frozen=True)
class Seeded:
    """One seeded document as the API reports it at the end."""

    mrn: str
    filename: str
    status: str
    fact_count: int


def sign_in(
    base_url: str, email: str, password: str, transport: httpx.BaseTransport | None = None
) -> httpx.Client:
    """A client signed in as `email`. The session cookie goes in a header by hand,
    because locally it is Secure and httpx never sends a Secure cookie over plain HTTP."""
    client = httpx.Client(base_url=base_url, timeout=30, transport=transport)
    response = client.post("/auth/login", json={"email": email, "password": password})
    if response.status_code == 401:
        raise SeedFailed(
            f"{email} could not sign in. Run `python -m app.seed` on this database, and set "
            "SEED_PASSWORD to the password it used."
        )
    response.raise_for_status()
    client.headers["Cookie"] = f"{SESSION_COOKIE}={response.cookies[SESSION_COOKIE]}"
    return client


def user_ids(admin: httpx.Client, emails: list[str]) -> list[int]:
    by_email = {user["email"]: user["id"] for user in _json(admin.get("/admin/users"))}
    missing = [email for email in emails if email not in by_email]
    if missing:
        raise SeedFailed(f"No user {', '.join(missing)}. Run `python -m app.seed` first.")
    return [by_email[email] for email in emails]


def ensure_patient(nurse: httpx.Client, admin: httpx.Client, patient: dict[str, Any]) -> int:
    """The patient's id: created by the nurse, or, if the MRN is taken, found by the
    admin, who sees every patient (the nurse sees only her own)."""
    response = nurse.post("/patients", json=patient)
    if response.status_code != 409:
        return int(_json(response)["id"])
    found = all_patients(admin).get(patient["mrn"])
    if found is None:
        raise SeedFailed(f"{patient['mrn']} is taken, but the admin cannot find it.")
    return found


def all_patients(admin: httpx.Client) -> dict[str, int]:
    """Every patient's id by MRN, as the admin sees them: all of them, assigned or not."""
    return {found["mrn"]: int(found["id"]) for found in _json(admin.get("/admin/patients"))}


def assignees(admin: httpx.Client, patient_id: int) -> set[int]:
    """The ids of the users assigned to the patient."""
    response = admin.get(f"/admin/patients/{patient_id}/assignments")
    return {int(assignment["user_id"]) for assignment in _json(response)}


def ensure_assigned(admin: httpx.Client, patient_id: int, user_id: int) -> None:
    """Assigns the user to the patient. 409 means already assigned: nothing to do."""
    response = admin.post(f"/admin/patients/{patient_id}/assignments", json={"user_id": user_id})
    if response.status_code != 409:
        _ok(response)


def ensure_unassigned(admin: httpx.Client, patient_id: int, user_id: int) -> None:
    """Takes the user off the patient. 409 means not assigned: nothing to do."""
    response = admin.delete(f"/admin/patients/{patient_id}/assignments/{user_id}")
    if response.status_code != 409:
        _ok(response)


def portal_email(mrn: str) -> str:
    """Where a seeded patient signs in to the portal: `syn-00001@patient.example`."""
    return f"{mrn.lower()}@{PORTAL_DOMAIN}"


def portal_accounts(admin: httpx.Client) -> dict[int, dict[str, Any]]:
    """Each patient's portal account, active or not, by patient id."""
    return {int(user["patient_id"]): user for user in _json(admin.get("/admin/users"))
            if user.get("patient_id") is not None}


def ensure_portal_account(
    admin: httpx.Client, patient_id: int, mrn: str, full_name: str, password: str
) -> bool:
    """Gives the patient a portal account, named as the patient, at `portal_email(mrn)`,
    with `password`. Returns whether it made one: an account the patient has already,
    even deactivated, is kept, since a patient has at most one and users are never
    deleted. 409 means one appeared meanwhile, or the email is taken: nothing to do."""
    if patient_id in portal_accounts(admin):
        return False
    response = admin.post("/admin/users", json={
        "email": portal_email(mrn), "full_name": full_name, "role": "patient",
        "password": password, "patient_id": patient_id,
    })
    if response.status_code == 409:
        return False
    _ok(response)
    return True


def deactivate_portal_account(admin: httpx.Client, patient_id: int) -> bool:
    """Signs the patient's portal account out and keeps it from signing in again.
    Returns whether it changed anything: no account, or one already deactivated, is
    left as it is."""
    account = portal_accounts(admin).get(patient_id)
    if account is None or not account.get("is_active", True):
        return False
    response = admin.post(f"/admin/users/{account['id']}/deactivate")
    if response.status_code == 409:
        return False
    _ok(response)
    return True


def upload_missing(
    nurse: httpx.Client, patient_id: int, documents: list[dict[str, Any]], data_dir: Path
) -> tuple[list[int], int]:
    """Uploads each labelled document the patient does not have yet. Returns the ids of
    the patient's documents that hold the labelled files, and how many it uploaded.

    "Has it" means a stored file with the same bytes, so a copy someone uploaded by
    hand under another name counts, and is not read and counted twice."""
    have = {
        hashlib.sha256(_file(nurse, document["id"])).hexdigest(): int(document["id"])
        for document in patient_documents(nurse, patient_id)
    }
    ids, uploaded = [], 0
    for document in documents:
        path = data_dir / document["path"]
        content = path.read_bytes()
        found = have.get(hashlib.sha256(content).hexdigest())
        if found is None:
            response = nurse.post(
                f"/patients/{patient_id}/documents",
                files={"file": (path.name, content, _MIME_TYPES[path.suffix])},
                data={"doc_type": document["doc_type"],
                      "document_date": document["document_date"]},
            )
            found, uploaded = int(_json(response)["id"]), uploaded + 1
        ids.append(found)
    return ids, uploaded


def wait_until_read(
    nurse: httpx.Client,
    patients: dict[str, int],
    seeded_ids: set[int],
    *,
    wait_seconds: float = WAIT_SECONDS,
    sleep: Callable[[float], None] = time.sleep,
) -> list[Seeded]:
    """Polls each patient's documents until none of the seeded ones is Queued or
    Reading, or the wait runs out; returns where each one ended."""
    deadline = time.monotonic() + wait_seconds
    while True:
        seeded = [
            Seeded(mrn, doc["filename"], doc["status"], doc["fact_count"])
            for mrn, patient_id in patients.items()
            for doc in patient_documents(nurse, patient_id)
            if doc["id"] in seeded_ids
        ]
        if not any(doc.status in STILL_READING for doc in seeded):
            return seeded
        if time.monotonic() >= deadline:
            return seeded
        sleep(POLL_SECONDS)


def seed(
    base_url: str,
    password: str,
    *,
    data_dir: Path = DATA_DIR,
    transport: httpx.BaseTransport | None = None,
    wait_seconds: float = WAIT_SECONDS,
    sleep: Callable[[float], None] = time.sleep,
    say: Callable[[str], None] = print,
) -> list[Seeded]:
    """Seeds every patient and document in `labels.json` and returns where each
    document ended. Each patient gets both staff assigned before its uploads, and a
    portal account with the same password."""
    labels = json.loads((data_dir / "labels.json").read_text())
    nurse = sign_in(base_url, NURSE, password, transport)
    admin = sign_in(base_url, ADMIN, password, transport)
    staff = user_ids(admin, [NURSE, CLINICIAN])
    portals = len(password) >= PASSWORD_MIN_LENGTH
    if not portals:
        say(SHORT_PASSWORD)

    patients: dict[str, int] = {}
    seeded_ids: set[int] = set()
    for patient in labels["patients"]:
        mrn = patient["mrn"]
        patients[mrn] = patient_id = ensure_patient(nurse, admin, patient)
        for user_id in staff:
            ensure_assigned(admin, patient_id, user_id)
        documents = [doc for doc in labels["documents"] if doc["mrn"] == mrn]
        ids, uploaded = upload_missing(nurse, patient_id, documents, data_dir)
        seeded_ids.update(ids)
        line = f"{mrn}: uploaded {uploaded} of {len(documents)} documents"
        if portals:
            added = ensure_portal_account(admin, patient_id, mrn, patient["full_name"], password)
            line += f"; portal account {portal_email(mrn)} {'added' if added else 'already there'}"
        say(line)

    say("Waiting for the worker to read them...")
    return wait_until_read(nurse, patients, seeded_ids, wait_seconds=wait_seconds, sleep=sleep)


def patient_documents(nurse: httpx.Client, patient_id: int) -> list[dict[str, Any]]:
    """The patient's documents, each with its `status` and `fact_count`."""
    return list(_json(nurse.get(f"/patients/{patient_id}/documents")))


def document_facts(nurse: httpx.Client, patient_id: int, document_id: int) -> list[dict[str, Any]]:
    """The facts read from one of the patient's documents."""
    response = nurse.get(f"/patients/{patient_id}/facts", params={"document_id": document_id})
    return list(_json(response))


def _file(nurse: httpx.Client, document_id: int) -> bytes:
    return _ok(nurse.get(f"/documents/{document_id}/file")).content


def _json(response: httpx.Response) -> Any:
    return _ok(response).json()


def _ok(response: httpx.Response) -> httpx.Response:
    if response.is_error:
        raise SeedFailed(
            f"{response.request.method} {response.request.url.path} answered "
            f"{response.status_code}: {_reason(response)}"
        )
    return response


def _reason(response: httpx.Response) -> str:
    """The server's reason for a refusal, without what it echoes back. A validation
    error (422) lists each field with its input, which can be the seed password, so
    only the field and the message are kept."""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        return response.text[:300]
    if isinstance(detail, list):
        return "; ".join(
            f"{'.'.join(str(part) for part in error.get('loc', []))}: {error.get('msg')}"
            for error in detail if isinstance(error, dict))
    return str(detail)[:300]


def main() -> int:
    password = os.environ.get("SEED_PASSWORD")
    if not password:
        print("Set SEED_PASSWORD to the seed users' password.", file=sys.stderr)
        return 1
    try:
        seeded = seed(os.environ.get("BASE_URL", LOCAL_API).rstrip("/"), password)
    except (SeedFailed, httpx.HTTPError) as error:
        print(f"Seed failed: {error}", file=sys.stderr)
        return 1
    for doc in seeded:
        print(f"{doc.mrn}  {doc.filename:<32} {doc.status:<8} {doc.fact_count} facts")
    unfinished = [doc for doc in seeded if doc.status != "done"]
    print(f"{len(seeded) - len(unfinished)} of {len(seeded)} documents Done.")
    return 1 if unfinished else 0


if __name__ == "__main__":
    sys.exit(main())
