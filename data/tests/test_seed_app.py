"""`seed_app.py` against a fake CareLoop API in memory: what it creates, assigns and
uploads on a fresh server, and that a second run, a patient someone else made, an
assignment that exists, a copy uploaded under another name, a Failed document and a
missing seed user each do the right thing. The fake API is `fake_careloop.py`."""

import json
from pathlib import Path

import httpx
import pytest
from app.seed import SEED_USERS
from fake_careloop import PASSWORD, FakeCareLoop

import seed_app
from seed_app import ADMIN, CLINICIAN, NURSE, SeedFailed, seed

LABELS = json.loads((seed_app.DATA_DIR / "labels.json").read_text())


def run(api: FakeCareLoop) -> list[seed_app.Seeded]:
    return seed("http://test", PASSWORD, transport=api.transport(), sleep=lambda _: None,
                say=lambda _: None)


def test_the_emails_are_the_seed_users() -> None:
    assert {NURSE: "nurse", CLINICIAN: "clinician", ADMIN: "admin"} == {
        email: role.value for email, _, role in SEED_USERS}


def test_a_fresh_server_gets_every_patient_and_document_read() -> None:
    api = FakeCareLoop()
    seeded = run(api)

    assert sorted(p["mrn"] for p in api.patients.values()) == [
        p["mrn"] for p in LABELS["patients"]]
    nurse, clinician = api.users[NURSE], api.users[CLINICIAN]
    assert api.assignments == {(user, pid) for pid in api.patients for user in (nurse, clinician)}
    uploaded = {(api.patients[d["patient_id"]]["mrn"], d["filename"], d["doc_type"],
                 d["document_date"]) for d in api.documents}
    assert uploaded == {(d["mrn"], Path(d["path"]).name, d["doc_type"], d["document_date"])
                        for d in LABELS["documents"]}
    assert len(seeded) == 24
    assert {doc.status for doc in seeded} == {"done"}


def test_each_patient_has_both_staff_before_its_first_upload() -> None:
    api = FakeCareLoop()
    run(api)
    first_upload = api.calls.index("POST /patients/1/documents")
    assignments = [call for call in api.calls[:first_upload] if call.endswith("/assignments")]
    assert assignments == ["POST /admin/patients/1/assignments"] * 2


def test_a_second_run_uploads_nothing() -> None:
    api = FakeCareLoop()
    run(api)
    api.calls.clear()
    seeded = run(api)
    assert not [call for call in api.calls if call.endswith("/documents") and "POST" in call]
    assert len(api.documents) == 24
    assert len(seeded) == 24


def test_a_copy_uploaded_under_another_name_is_not_uploaded_again() -> None:
    # As SYN-00002 on the VM: the clinician made it and uploaded its files renamed.
    api = FakeCareLoop()
    patient_id = api.add_patient("SYN-00002", creator=CLINICIAN)
    renamed = []
    for doc in LABELS["documents"]:
        if doc["mrn"] == "SYN-00002":
            path = seed_app.DATA_DIR / doc["path"]
            name = f"{path.stem}_SYN-00002{path.suffix}"
            renamed.append(name)
            api.add_document(patient_id, name, path.read_bytes(), status="done")

    seeded = run(api)

    assert sorted(d["filename"] for d in api.documents if d["patient_id"] == patient_id) == (
        sorted(renamed))
    assert sorted(d.filename for d in seeded if d.mrn == "SYN-00002") == sorted(renamed)
    assert len(seeded) == 24


def test_a_file_of_the_same_name_with_other_bytes_is_uploaded() -> None:
    api = FakeCareLoop()
    patient_id = api.add_patient("SYN-00001", creator=NURSE)
    api.add_document(patient_id, "lab_report.pdf", b"%PDF- something else", status="done")

    run(api)

    assert sum(d["filename"] == "lab_report.pdf" and d["patient_id"] == patient_id
               for d in api.documents) == 2


def test_a_patient_someone_else_made_is_found_by_the_admin_and_assigned() -> None:
    api = FakeCareLoop(users=(NURSE, CLINICIAN, ADMIN, "other@clinic.example"))
    other_id = api.add_patient("SYN-00001", creator="other@clinic.example")

    run(api)

    assert sum(p["mrn"] == "SYN-00001" for p in api.patients.values()) == 1
    assert (api.users[NURSE], other_id) in api.assignments
    assert (api.users[CLINICIAN], other_id) in api.assignments
    assert sum(doc["patient_id"] == other_id for doc in api.documents) == 3


def test_an_assignment_that_exists_counts_as_done() -> None:
    api = FakeCareLoop()
    patient_id = api.add_patient("SYN-00001", creator=NURSE)
    api.assignments.add((api.users[CLINICIAN], patient_id))

    run(api)  # both assignment calls for SYN-00001 answer 409

    assert sum(doc["patient_id"] == patient_id for doc in api.documents) == 3


def test_a_failed_document_is_reported_and_the_run_exits_with_1(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    api = FakeCareLoop()
    api.fail = {"lab_report.pdf"}
    real_sign_in = seed_app.sign_in
    monkeypatch.setattr(seed_app, "sign_in", lambda url, email, password, _=None:
                        real_sign_in(url, email, password, api.transport()))
    monkeypatch.setattr(seed_app, "POLL_SECONDS", 0)
    monkeypatch.setenv("SEED_PASSWORD", PASSWORD)
    monkeypatch.setenv("BASE_URL", "http://test/")

    assert seed_app.main() == 1
    assert "failed" in capsys.readouterr().out


def test_a_document_still_reading_when_the_wait_runs_out_is_reported() -> None:
    api = FakeCareLoop()
    seeded = seed("http://test", PASSWORD, transport=api.transport(), wait_seconds=0,
                  sleep=lambda _: None, say=lambda _: None)
    assert {doc.status for doc in seeded} == {"reading"}


def test_a_missing_seed_user_stops_before_anything_is_created() -> None:
    api = FakeCareLoop(users=(NURSE, ADMIN))
    with pytest.raises(SeedFailed, match=CLINICIAN):
        run(api)
    assert not api.patients


def test_a_wrong_password_says_to_run_the_user_seed() -> None:
    with pytest.raises(SeedFailed, match="app.seed"):
        seed("http://test", "wrong", transport=FakeCareLoop().transport())


def test_no_password_exits_with_1(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SEED_PASSWORD", raising=False)
    assert seed_app.main() == 1


def test_each_patient_gets_one_portal_account_named_as_them() -> None:
    api = FakeCareLoop()
    run(api)

    accounts = sorted(api.accounts.values(), key=lambda a: a["email"])
    assert [(a["email"], a["full_name"], a["role"], api.patients[a["patient_id"]]["mrn"])
            for a in accounts] == [
        (f"{p['mrn'].lower()}@patient.example", p["full_name"], "patient", p["mrn"])
        for p in LABELS["patients"]]
    assert {a["password"] for a in accounts} == {PASSWORD}
    assert api.active_portal_accounts()["SYN-00001"] == "syn-00001@patient.example"


def test_a_second_run_adds_no_portal_account_and_keeps_a_deactivated_one() -> None:
    api = FakeCareLoop()
    run(api)
    first = next(a for a in api.accounts.values() if a["email"] == "syn-00001@patient.example")
    first["is_active"] = False

    run(api)

    assert len(api.accounts) == len(LABELS["patients"])
    assert first["is_active"] is False  # an admin's deactivation stands


def test_a_seed_password_too_short_for_a_portal_account_seeds_the_rest(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import fake_careloop

    monkeypatch.setattr(fake_careloop, "PASSWORD", "change_me")
    api, said = FakeCareLoop(), []
    seeded = seed("http://test", "change_me", transport=api.transport(), sleep=lambda _: None,
                  say=said.append)

    assert api.accounts == {}
    assert len(seeded) == 24
    assert said[0] == seed_app.SHORT_PASSWORD


def test_a_refusal_never_echoes_what_was_sent() -> None:
    """FastAPI's 422 lists each field with its input, which can be the seed password."""
    request = httpx.Request("POST", "http://test/admin/users")
    response = httpx.Response(422, request=request, json={"detail": [
        {"type": "string_too_short", "loc": ["body", "password"],
         "msg": "String should have at least 12 characters", "input": "the-password"}]})

    with pytest.raises(SeedFailed) as refused:
        seed_app._ok(response)

    assert str(refused.value) == ("POST /admin/users answered 422: "
                                  "body.password: String should have at least 12 characters")
    assert "the-password" not in str(refused.value)
