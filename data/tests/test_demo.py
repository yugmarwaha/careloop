"""The demo copies: each says what SYN-00006's documents say, except the MRN. And
`prepare` and `next` against the fake API: after each one exactly one copy is
assigned, and it is the right one."""

import json
from pathlib import Path
from typing import Any

import pytest
from fake_careloop import PASSWORD, FakeCareLoop
from pypdf import PdfReader

import demo
from demo import SOURCE_MRN, Round, copy_mrn, next_round, prepare, render_copy
from generate import DATA_DIR, DOC_TYPES, generate, load_records
from seed_app import CLINICIAN, NURSE, SeedFailed

LABELS = json.loads((DATA_DIR / "labels.json").read_text("utf-8"))
SOURCE_DOCS = [d for d in LABELS["documents"] if d["mrn"] == SOURCE_MRN]
COPIES = [copy_mrn(1), copy_mrn(2)]


def _text(path: Path) -> list[str]:
    return [line.strip() for page in PdfReader(path).pages
            for line in (page.extract_text() or "").splitlines() if line.strip()]


def _as_source(label: dict[str, Any], mrn: str) -> dict[str, Any]:
    """A copy's label with its MRN put back to SYN-00006's, in the fields that hold it."""
    return {**label, "mrn": SOURCE_MRN, "path": label["path"].replace(mrn, SOURCE_MRN),
            "facts": [{**f, "id": f["id"].replace(mrn, SOURCE_MRN, 1)} for f in label["facts"]]}


def test_copy_mrns_count_from_one() -> None:
    assert [copy_mrn(n) for n in (1, 2, 10)] == ["DEMO-01", "DEMO-02", "DEMO-10"]


@pytest.mark.parametrize("mrn", COPIES)
def test_a_copy_has_the_source_facts_dates_and_scan(tmp_path: Path, mrn: str) -> None:
    made = render_copy(mrn, tmp_path / "demo")
    assert [d["doc_type"] for d in made] == list(DOC_TYPES)
    for label in made:
        assert label["mrn"] == mrn
        assert label["path"].startswith(f"demo/{mrn}/")
        assert all(f["id"].startswith(f"{mrn}/") for f in label["facts"])
        assert (tmp_path / label["path"]).is_file()
    # The facts, dates, pages and the scanned lab report, as labelled for SYN-00006.
    source = [{k: v for k, v in d.items() if k != "path"} for d in SOURCE_DOCS]
    copied = [{k: v for k, v in _as_source(d, mrn).items() if k != "path"} for d in made]
    assert copied == source
    assert [Path(d["path"]).name for d in made] == [Path(d["path"]).name for d in SOURCE_DOCS]


def test_the_planted_changes_survive_the_copy(tmp_path: Path) -> None:
    """An MRN not in `PLANTS` would get no plant; the copy is drawn from SYN-00006's chart."""
    made = {d["doc_type"]: d["facts"] for d in render_copy(copy_mrn(1), tmp_path / "demo")}
    prescribed = {f["name"]: f for f in made["prescription"]}
    assert prescribed["levothyroxine"]["dose_unit_text"] == "mcg"
    assert prescribed["amlodipine"]["frequency"] == "twice daily"


@pytest.fixture(scope="module")
def original_pdfs(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("original")
    generate(root, load_records(), scan=False)
    return root / "documents" / SOURCE_MRN


@pytest.mark.parametrize("mrn", COPIES)
def test_a_copy_reads_as_the_source_but_the_mrn(
    original_pdfs: Path, tmp_path: Path, mrn: str
) -> None:
    render_copy(mrn, tmp_path / "demo", scan=False)
    for doc_type in DOC_TYPES:
        original = _text(original_pdfs / f"{doc_type}.pdf")
        copied = _text(tmp_path / "demo" / mrn / f"{doc_type}.pdf")
        differing = [(a, b) for a, b in zip(original, copied, strict=True) if a != b]
        assert differing == [(f"MRN: {SOURCE_MRN}", f"MRN: {mrn}")], doc_type


# ---- prepare and next ----------------------------------------------------------------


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


def test_prepare_makes_the_copies_and_leaves_only_the_first_assigned(tmp_path: Path) -> None:
    api = _api()
    shown = _prepare(api, tmp_path / "demo", 3)

    assert shown.current == "DEMO-01"
    assert _assigned(api) == {"DEMO-01": BOTH}
    # Only the shown copy's patient can sign in to the portal.
    assert api.active_portal_accounts() == {"DEMO-01": "demo-01@patient.example"}
    assert shown.portal == "demo-01@patient.example"
    source = next(p for p in LABELS["patients"] if p["mrn"] == SOURCE_MRN)
    assert sorted(p["mrn"] for p in api.patients.values()) == ["DEMO-01", "DEMO-02", "DEMO-03"]
    for patient in api.patients.values():
        assert {k: patient[k] for k in ("full_name", "date_of_birth", "sex")} == {
            k: source[k] for k in ("full_name", "date_of_birth", "sex")}
    # The discharge summary and the scanned lab report, with SYN-00006's dates; the
    # prescription is left for the presenter to upload live.
    expected = {(d["doc_type"], Path(d["path"]).name, d["document_date"])
                for d in SOURCE_DOCS if d["doc_type"] != "prescription"}
    for patient_id in api.patients:
        uploaded = {(d["doc_type"], d["filename"], d["document_date"])
                    for d in api.documents if d["patient_id"] == patient_id}
        assert uploaded == expected
    assert [str(check) for check in shown.checks] == [
        f"{mrn}  discharge_summary.pdf 3/8 facts, lab_report.jpg 3/9 facts  ready"
        for mrn in ("DEMO-01", "DEMO-02", "DEMO-03")]
    assert shown.ready
    live = tmp_path / "demo" / "DEMO-01" / "prescription.pdf"
    assert shown.live == demo.LiveUpload(live, "prescription", "2026-10-11")
    assert shown.live.file.is_file()
    assert str(shown.live) == f"{live}, as Prescription, dated 2026-10-11"


def test_each_next_moves_to_the_following_copy(tmp_path: Path) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 3)

    for expected in ("DEMO-02", "DEMO-03"):
        shown = _next(api, out)
        assert shown.current == expected
        assert _assigned(api) == {expected: BOTH}
        # Exactly one demo copy has an active portal account: the one now shown.
        assert api.active_portal_accounts() == {expected: f"{expected.lower()}@patient.example"}
        assert shown.live.file == out / expected / "prescription.pdf"
        assert [check.mrn for check in shown.checks] == [expected]
    assert len(api.documents) == 6  # next uploads nothing the copies already have


def test_next_after_the_last_copy_is_refused_and_changes_nothing(tmp_path: Path) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 1)

    with pytest.raises(SeedFailed, match="prepare --count 2"):
        _next(api, out)
    assert _assigned(api) == {"DEMO-01": BOTH}


def test_next_assigns_the_following_copy_before_it_hides_the_current_one(
    tmp_path: Path,
) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 2)
    api.calls.clear()

    _next(api, out)

    patients = {p["mrn"]: p["id"] for p in api.patients.values()}
    assign = api.calls.index(f"POST /admin/patients/{patients['DEMO-02']}/assignments")
    hide = api.calls.index(f"DELETE /admin/patients/{patients['DEMO-01']}/assignments/"
                           f"{api.users[NURSE]}")
    assert assign < hide


def test_a_next_interrupted_with_two_copies_assigned_finishes_when_run_again(
    tmp_path: Path,
) -> None:
    api = _api()
    out = tmp_path / "demo"
    _prepare(api, out, 3)
    second = next(p["id"] for p in api.patients.values() if p["mrn"] == "DEMO-02")
    api.assignments |= {(api.users[NURSE], second), (api.users[CLINICIAN], second)}

    assert _next(api, out).current == "DEMO-02"
    assert _assigned(api) == {"DEMO-02": BOTH}
    assert api.active_portal_accounts() == {"DEMO-02": "demo-02@patient.example"}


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


def test_prepare_shows_the_first_ready_copy_and_hides_the_rest(tmp_path: Path) -> None:
    api = _api()
    api.empty = {("DEMO-01", "lab_report.jpg")}
    shown = _prepare(api, tmp_path / "demo", 3)

    assert shown.current == "DEMO-02"
    assert _assigned(api) == {"DEMO-02": BOTH}
    assert [check.ready for check in shown.checks] == [False, True, True]
    assert shown.checks[0].problems == ["lab_report.jpg is Done with 0 facts"]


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


def test_with_no_ready_copy_prepare_keeps_its_place_on_the_first(tmp_path: Path) -> None:
    api = _api()
    api.empty = {("DEMO-01", "lab_report.jpg"), ("DEMO-02", "lab_report.jpg")}
    shown = _prepare(api, tmp_path / "demo", 2)

    assert not shown.ready
    assert shown.current == "DEMO-01"
    assert _assigned(api) == {"DEMO-01": BOTH}
    # A larger pool moves on from it to the first ready copy.
    assert _prepare(api, tmp_path / "demo", 3).current == "DEMO-03"
    assert _assigned(api) == {"DEMO-03": BOTH}


def test_next_skips_a_copy_that_is_not_ready(tmp_path: Path) -> None:
    api = _api()
    api.empty = {("DEMO-02", "lab_report.jpg")}
    out = tmp_path / "demo"
    _prepare(api, out, 3)

    shown = _next(api, out)

    assert shown.current == "DEMO-03"
    assert _assigned(api) == {"DEMO-03": BOTH}
    assert [(check.mrn, check.ready) for check in shown.checks] == [
        ("DEMO-02", False), ("DEMO-03", True)]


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
