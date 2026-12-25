"""A fake CareLoop API in memory, for the scripts that drive a running app through its
routes (`seed_app.py`, `demo.py`): sign-in, patients, assignments, portal accounts,
documents and files. It answers like the real routes, with the status codes the scripts
rely on."""

import json
from typing import Any

import httpx

from seed_app import ADMIN, CLINICIAN, NURSE

PASSWORD = "seed-password-for-tests"


class FakeCareLoop:
    """The routes the scripts use, with sessions, assignments, stored files and a worker
    that reads a document on the next poll, or fails the files named in `fail`.

    A document the worker reads gets the medication facts `fact_names` lists for its
    file name, or three unnamed facts; one whose (MRN, file name) is in `empty` is read
    as Done with no facts, as the model sometimes reads a scan."""

    def __init__(self, users: tuple[str, ...] = (NURSE, CLINICIAN, ADMIN)) -> None:
        self.users = {email: index + 1 for index, email in enumerate(users)}
        self.patients: dict[int, dict[str, Any]] = {}
        self.assignments: set[tuple[int, int]] = set()
        self.documents: list[dict[str, Any]] = []
        self.files: dict[int, bytes] = {}  # by document id, as the uploads volume
        self.fail: set[str] = set()
        self.fact_names: dict[str, list[str]] = {}
        self.empty: set[tuple[str, str]] = set()
        self.facts: dict[int, list[str]] = {}  # by document id, once read
        # The portal accounts the admin made, by user id, as `/admin/users` lists them.
        self.accounts: dict[int, dict[str, Any]] = {}
        self.calls: list[str] = []

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def add_patient(self, mrn: str, creator: str, **fields: Any) -> int:
        patient_id = len(self.patients) + 1
        self.patients[patient_id] = {"full_name": mrn, **fields, "id": patient_id, "mrn": mrn}
        self.assignments.add((self.users[creator], patient_id))
        return patient_id

    def add_document(self, patient_id: int, filename: str, content: bytes,
                     status: str = "queued", **fields: str) -> int:
        document_id = len(self.documents) + 1
        self.documents.append({"id": document_id, "patient_id": patient_id,
                               "filename": filename, "status": status, "fact_count": 3,
                               **fields})
        self.files[document_id] = content
        return document_id

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        self.calls.append(f"{method} {path}")
        if path == "/auth/login":
            body = json.loads(request.content)
            if body["email"] not in self.users or body["password"] != PASSWORD:
                return httpx.Response(401)
            # Secure, as on a laptop: the script must send it by hand over plain HTTP.
            return httpx.Response(200, json={}, headers={
                "Set-Cookie": f"careloop_session=token-{body['email']}; Secure; HttpOnly"})
        user = request.headers.get("Cookie", "").removeprefix("careloop_session=token-")
        if path.startswith("/admin"):
            return self.admin(request, user, path, method)
        if path == "/patients" and method == "POST":
            body = json.loads(request.content)
            mrn = body.pop("mrn")
            if any(patient["mrn"] == mrn for patient in self.patients.values()):
                return httpx.Response(409)
            return httpx.Response(201, json={"id": self.add_patient(mrn, user, **body)})
        if path.startswith("/documents/"):  # GET /documents/{id}/file
            document_id = int(path.split("/")[2])
            patient_id = self.documents[document_id - 1]["patient_id"]
            if (self.users.get(user), patient_id) not in self.assignments:
                return httpx.Response(404)
            return httpx.Response(200, content=self.files[document_id])
        patient_id = int(path.split("/")[2])
        if (self.users.get(user), patient_id) not in self.assignments:
            return httpx.Response(404)
        if method == "POST":
            return self.upload(request, user, patient_id)
        if path.endswith("/facts"):
            document_id = int(request.url.params["document_id"])
            return httpx.Response(200, json=[
                {"document_id": document_id, "normalized_name": None,
                 "current": {"kind": "medication", "name": name}}
                for name in self.facts.get(document_id, [])])
        mine = [doc for doc in self.documents if doc["patient_id"] == patient_id]
        for doc in mine:  # the worker reads between polls
            if doc["status"] == "queued":
                doc["status"] = "reading"
            elif doc["status"] == "reading":
                self.read(doc)
        return httpx.Response(200, json=mine)

    def read(self, doc: dict[str, Any]) -> None:
        if doc["filename"] in self.fail:
            doc["status"] = "failed"
            return
        mrn = self.patients[doc["patient_id"]]["mrn"]
        if (mrn, doc["filename"]) in self.empty:
            names = []
        else:
            names = self.fact_names.get(doc["filename"], ["fact 1", "fact 2", "fact 3"])
        self.facts[doc["id"]] = names
        doc["status"], doc["fact_count"] = "done", len(names)

    def admin(self, request: httpx.Request, user: str, path: str, method: str) -> httpx.Response:
        if user != ADMIN:
            return httpx.Response(403)
        if path == "/admin/users" and method == "GET":
            staff = [{"id": user_id, "email": email, "patient_id": None, "is_active": True}
                     for email, user_id in self.users.items()]
            return httpx.Response(200, json=staff + list(self.accounts.values()))
        if path == "/admin/users":  # POST: a portal account, as the scripts make them
            return self.add_account(json.loads(request.content))
        if path.startswith("/admin/users/"):  # POST /admin/users/{id}/deactivate
            account = self.accounts[int(path.split("/")[3])]
            if not account["is_active"]:
                return httpx.Response(409)
            account["is_active"] = False
            return httpx.Response(200, json=account)
        if path == "/admin/patients":
            return httpx.Response(200, json=list(self.patients.values()))
        # /admin/patients/{patient_id}/assignments[/{user_id}]
        parts = path.split("/")
        patient_id = int(parts[3])
        if method == "GET":
            return httpx.Response(200, json=[
                {"user_id": user_id} for user_id, pid in sorted(self.assignments)
                if pid == patient_id])
        if method == "DELETE":
            pair = (int(parts[5]), patient_id)
            if pair not in self.assignments:
                return httpx.Response(409)
            self.assignments.remove(pair)
            return httpx.Response(204)
        pair = (json.loads(request.content)["user_id"], patient_id)
        if pair in self.assignments:
            return httpx.Response(409)
        self.assignments.add(pair)
        return httpx.Response(201, json={})

    def add_account(self, body: dict[str, Any]) -> httpx.Response:
        """A new user, refused as the backend refuses it: an email in use, in any case,
        or a second account for one patient, gets 409."""
        emails = {*self.users, *(a["email"] for a in self.accounts.values())}
        if body["email"].lower() in emails or any(
                a["patient_id"] == body["patient_id"] for a in self.accounts.values()):
            return httpx.Response(409)
        user_id = len(self.users) + len(self.accounts) + 1
        self.accounts[user_id] = {
            "id": user_id, "email": body["email"].lower(), "full_name": body["full_name"],
            "role": body["role"], "patient_id": body["patient_id"], "is_active": True,
            "password": body["password"],
        }
        return httpx.Response(201, json=self.accounts[user_id])

    def active_portal_accounts(self) -> dict[str, str]:
        """MRN to email, for each active portal account."""
        return {self.patients[a["patient_id"]]["mrn"]: a["email"]
                for a in self.accounts.values() if a["is_active"]}

    def upload(self, request: httpx.Request, user: str, patient_id: int) -> httpx.Response:
        boundary = request.headers["content-type"].split("boundary=")[1].encode()
        fields, filename, content = {}, "", b""
        for part in request.content.split(b"--" + boundary)[1:-1]:
            head, value = part.split(b"\r\n\r\n", 1)
            value = value.removesuffix(b"\r\n")
            if b'filename="' in head:
                filename = head.split(b'filename="')[1].split(b'"')[0].decode()
                content = value
            else:
                fields[head.split(b'name="')[1].split(b'"')[0].decode()] = value.decode()
        document_id = self.add_document(patient_id, filename, content, **fields)
        return httpx.Response(201, json={"id": document_id})
