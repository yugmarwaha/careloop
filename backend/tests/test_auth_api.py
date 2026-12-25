from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth import SESSION_COOKIE
from app.config import get_settings
from app.main import app
from app.passwords import hash_password
from app.tables import Patient
from app.users import Role, User, UserSession

PASSWORD = "seed-password"
NURSE = {"email": "nokafor@clinic.example", "password": PASSWORD}


@pytest.fixture
def client(db: Session, client_for: Callable[[FastAPI], TestClient]) -> TestClient:
    db.add(
        User(
            email="nokafor@clinic.example",
            full_name="Nkem Okafor",
            role=Role.nurse,
            password_hash=hash_password(PASSWORD),
        )
    )
    db.commit()
    return client_for(app)


def test_log_in_answers_with_the_user_and_sets_a_safe_cookie(client: TestClient) -> None:
    response = client.post("/auth/login", json=NURSE)

    assert response.status_code == 200
    body = response.json()
    assert body == {
        "id": body["id"],
        "email": "nokafor@clinic.example",
        "full_name": "Nkem Okafor",
        "role": "nurse",
    }
    cookie = response.headers["set-cookie"].lower()
    assert cookie.startswith(f"{SESSION_COOKIE}=")
    for flag in ["httponly", "samesite=strict", "secure", "path=/", "max-age=43200"]:
        assert flag in cookie, flag


@pytest.mark.parametrize(
    "details",
    [
        {"email": "nokafor@clinic.example", "password": "wrong"},
        {"email": "nobody@clinic.example", "password": PASSWORD},
    ],
    ids=["wrong password", "unknown email"],
)
def test_log_in_with_wrong_details_says_the_same_thing_and_sets_no_cookie(
    client: TestClient, details: dict[str, str]
) -> None:
    response = client.post("/auth/login", json=details)

    assert response.status_code == 401
    assert response.json() == {"detail": "Email or password is incorrect."}
    assert "set-cookie" not in response.headers


def test_log_in_without_a_password_is_a_422(client: TestClient) -> None:
    assert client.post("/auth/login", json={"email": "x"}).status_code == 422


def test_me_answers_with_the_signed_in_user_only(client: TestClient) -> None:
    assert client.get("/auth/me").status_code == 401

    client.post("/auth/login", json=NURSE)
    response = client.get("/auth/me")

    assert response.status_code == 200
    assert response.json()["email"] == "nokafor@clinic.example"


def test_log_out_ends_the_session_and_clears_the_cookie(
    client: TestClient, db: Session
) -> None:
    client.post("/auth/login", json=NURSE)
    token = client.cookies[SESSION_COOKIE]

    response = client.post("/auth/logout")

    assert response.status_code == 204
    assert 'max-age=0' in response.headers["set-cookie"].lower()
    assert db.query(UserSession).count() == 0
    # The old token is dead even if a copy of it is sent again.
    client.cookies.set(SESSION_COOKIE, token)
    assert client.get("/auth/me").status_code == 401


def test_log_out_when_signed_out_is_still_204(client: TestClient) -> None:
    assert client.post("/auth/logout").status_code == 204


def test_cookie_drops_secure_only_when_configured_for_plain_http(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "false")
    get_settings.cache_clear()

    response = client.post("/auth/login", json=NURSE)

    assert "secure" not in response.headers["set-cookie"].lower()


# --- changing a password -------------------------------------------------------------

NEW_PASSWORD = "a longer new password"


def test_change_password_signs_in_with_the_new_one_and_keeps_this_browser(
    client: TestClient, client_for: Callable[[FastAPI], TestClient]
) -> None:
    client.post("/auth/login", json=NURSE)
    other_browser = client_for(app)
    other_browser.post("/auth/login", json=NURSE)

    response = client.post("/auth/password", json={
        "current_password": PASSWORD, "new_password": NEW_PASSWORD})

    assert response.status_code == 204
    assert client.get("/auth/me").status_code == 200  # this browser stays signed in
    # Another browser, which may be someone who learned the old password, is out.
    assert other_browser.get("/auth/me").status_code == 401
    fresh = client_for(app)
    assert fresh.post("/auth/login", json=NURSE).status_code == 401
    assert fresh.post("/auth/login", json={**NURSE, "password": NEW_PASSWORD}).status_code == 200


@pytest.mark.parametrize(
    ("current", "new", "message"),
    [
        ("wrong password", NEW_PASSWORD, "Your current password is not right."),
        (PASSWORD, "short", "Your new password needs at least 12 characters."),
        (PASSWORD, "x" * 1025, "Your new password can have at most 1,024 characters."),
        (PASSWORD, PASSWORD, "Your new password is the same as your current one."),
    ],
    ids=["wrong current", "too short", "too long", "the same"],
)
def test_a_refused_password_change_says_why_and_changes_nothing(
    client: TestClient, client_for: Callable[[FastAPI], TestClient], db: Session,
    current: str, new: str, message: str,
) -> None:
    client.post("/auth/login", json=NURSE)
    other_browser = client_for(app)
    other_browser.post("/auth/login", json=NURSE)
    stored = db.query(User).one().password_hash

    response = client.post("/auth/password", json={
        "current_password": current, "new_password": new})

    assert response.status_code == 422
    assert response.json() == {"detail": message}
    db.expire_all()
    assert db.query(User).one().password_hash == stored
    assert db.query(UserSession).count() == 2
    assert other_browser.get("/auth/me").status_code == 200


def test_change_password_signed_out_is_401(client: TestClient, db: Session) -> None:
    stored = db.query(User).one().password_hash

    response = client.post("/auth/password", json={
        "current_password": PASSWORD, "new_password": NEW_PASSWORD})

    assert response.status_code == 401
    assert db.query(User).one().password_hash == stored


def test_a_patient_can_change_their_password_too(
    client: TestClient, client_for: Callable[[FastAPI], TestClient], db: Session
) -> None:
    db.add(Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"))
    db.flush()
    db.add(User(email="syn-00412@patient.example", full_name="Daniel Reyes",
                role=Role.patient, patient_id=1, password_hash=hash_password(PASSWORD)))
    db.commit()
    patient = {"email": "syn-00412@patient.example", "password": PASSWORD}
    client.post("/auth/login", json=patient)

    response = client.post("/auth/password", json={
        "current_password": PASSWORD, "new_password": NEW_PASSWORD})

    assert response.status_code == 204
    signed_in = client_for(app).post("/auth/login", json={**patient, "password": NEW_PASSWORD})
    assert signed_in.json()["role"] == "patient"
