"""The demo copies: each says what SYN-00006's documents say, except the MRN. And
`prepare` and `next` against the fake API: after each one exactly one copy is
assigned, and it is the right one."""

from pathlib import Path

import pytest
from fake_careloop import PASSWORD, FakeCareLoop

import demo
from demo import Round, next_round, prepare
from seed_app import CLINICIAN, NURSE, SeedFailed


def _prepare(api: FakeCareLoop, out: Path, count: int) -> Round:
    return prepare("http://test", PASSWORD, count, out_dir=out, transport=api.transport(),
                   sleep=lambda _: None, say=lambda _: None)


def _next(api: FakeCareLoop, out: Path) -> Round:
    return next_round("http://test", PASSWORD, out_dir=out, transport=api.transport(),
                      sleep=lambda _: None, say=lambda _: None)


def _assigned(api: FakeCareLoop) -> dict[str, set[str]]:
    """Each DEMO copy that anyone is assigned to, with who."""
    emails = {user_id: email for email, user_id in api.users.items()}
    found: dict[str, set[str]] = {}
    for user_id, patient_id in api.assignments:
        mrn = api.patients[patient_id]["mrn"]
        if mrn.startswith("DEMO-"):
            found.setdefault(mrn, set()).add(emails[user_id])
    return found


BOTH = {NURSE, CLINICIAN}


def _api() -> FakeCareLoop:
    """A fake whose worker reads the discharge summary's three medications, as the model
    read DEMO-01's on the VM, and three facts from anything else."""
    api = FakeCareLoop()
    api.fact_names = {"discharge_summary.pdf": ["Amlodipine", "Levothyroxine", "Simvastatin"]}
    return api


def test_next_after_the_last_copy_is_refused_and_changes_nothing(tmp_path: Path) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 1)

    with pytest.raises(SeedFailed, match="prepare --count 2"):
        _next(api, out)
    assert _assigned(api) == {"DEMO-01": BOTH}


def test_prepare_again_adds_copies_and_leaves_the_shown_ones_alone(tmp_path: Path) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 2)
    _next(api, out)
    first = next(p["id"] for p in api.patients.values() if p["mrn"] == "DEMO-01")
    api.calls.clear()

    shown = _prepare(api, out, 4)

    assert shown.current == "DEMO-02"
    assert _assigned(api) == {"DEMO-02": BOTH}
    assert len(api.patients) == 4
    assert len(api.documents) == 8  # two new copies' two documents each
    # Read, to find the current copy, but never changed.
    assert not [call for call in api.calls
                if f"/patients/{first}/" in call and not call.startswith("GET")]


def test_with_copies_but_none_current_both_commands_refuse(tmp_path: Path) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 2)
    api.assignments.clear()

    with pytest.raises(SeedFailed, match="admin screen"):
        _prepare(api, out, 2)
    with pytest.raises(SeedFailed, match="admin screen"):
        _next(api, out)


def test_prepare_lists_each_copy_and_exits_with_1_if_one_is_not_ready(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    import seed_app

    api = _api()
    api.empty = {("DEMO-01", "lab_report.jpg")}
    real_sign_in = seed_app.sign_in
    monkeypatch.setattr(demo, "sign_in", lambda url, email, password, _=None:
                        real_sign_in(url, email, password, api.transport()))
    monkeypatch.setattr(demo, "DEMO_DIR", tmp_path / "demo")
    monkeypatch.setattr(seed_app, "POLL_SECONDS", 0)
    monkeypatch.setenv("SEED_PASSWORD", PASSWORD)
    monkeypatch.setenv("BASE_URL", "http://test/")

    assert demo.main(["prepare", "--count", "2"]) == 1
    out = capsys.readouterr()
    assert "DEMO-01  discharge_summary.pdf 3/8 facts, lab_report.jpg 0/9 facts  NOT READY: " \
        "lab_report.jpg is Done with 0 facts" in out.out
    assert "DEMO-02  discharge_summary.pdf 3/8 facts, lab_report.jpg 3/9 facts  ready" in out.out
    assert "Show DEMO-02. Upload live: " in out.out
    assert "Patient portal: sign in as demo-02@patient.example with the seed password." in out.out
    assert "as Prescription, dated 2026-10-11" in out.out
    assert "1 copies are not ready" in out.err
    assert "2 of the nurse's 50 uploads" in out.err


def test_no_password_exits_with_1(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SEED_PASSWORD", raising=False)
    assert demo.main(["next"]) == 1


@pytest.mark.parametrize("names, problem", [
    (["Amlodipine", "Simvastatin"], "discharge_summary.pdf has no levothyroxine fact"),
    (["Simvastatin"], "discharge_summary.pdf has no amlodipine or levothyroxine fact"),
])
def test_a_discharge_summary_without_the_c1_facts_is_not_ready(
    tmp_path: Path, names: list[str], problem: str
) -> None:
    api = _api()
    api.fact_names["discharge_summary.pdf"] = names
    shown = _prepare(api, tmp_path / "demo", 1)
    assert shown.checks[0].problems == [problem]


def test_a_failed_document_is_not_ready(tmp_path: Path) -> None:
    api = _api()
    api.fail = {"lab_report.jpg"}
    shown = _prepare(api, tmp_path / "demo", 1)
    assert shown.checks[0].problems == ["lab_report.jpg is Failed"]


def test_next_with_no_ready_copy_left_refuses_and_keeps_the_current_one(
    tmp_path: Path,
) -> None:
    api = _api()
    api.empty = {("DEMO-02", "lab_report.jpg"), ("DEMO-03", "lab_report.jpg")}
    out = tmp_path / "demo"
    _prepare(api, out, 3)

    with pytest.raises(SeedFailed) as refused:
        _next(api, out)

    message = str(refused.value)
    assert message.startswith("No ready copy after DEMO-01")
    assert "DEMO-02  discharge_summary.pdf 3/8 facts, lab_report.jpg 0/9 facts  NOT READY" in message
    assert "DEMO-03" in message
    assert "prepare --count 5" in message
    assert _assigned(api) == {"DEMO-01": BOTH}
