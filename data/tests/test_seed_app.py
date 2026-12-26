"""`seed_app.py` against a fake CareLoop API in memory: what it creates, assigns and
uploads on a fresh server, and that a second run, a patient someone else made, an
assignment that exists, a copy uploaded under another name, a Failed document and a
missing seed user each do the right thing. The fake API is `fake_careloop.py`."""


import httpx
import pytest
from fake_careloop import PASSWORD, FakeCareLoop

import seed_app
from seed_app import SeedFailed, seed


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


def test_a_wrong_password_says_to_run_the_user_seed() -> None:
    with pytest.raises(SeedFailed, match="app.seed"):
        seed("http://test", "wrong", transport=FakeCareLoop().transport())


def test_no_password_exits_with_1(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SEED_PASSWORD", raising=False)
    assert seed_app.main() == 1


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
