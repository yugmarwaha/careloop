"""The generated documents and labels: committed output matches the script, every
quote is on its page, every label is a valid fact, the scans are images the upload
accepts, and the only conflicts are the planted ones."""

import json
from datetime import date
from itertools import combinations
from pathlib import Path
from typing import Any

import pytest
from app.facts import ExtractedFact
from app.validation import check_fact
from PIL import Image
from pypdf import PdfReader

from generate import (
    _MARGIN,
    DATA_DIR,
    DISCHARGE,
    DOC_TYPES,
    LAB,
    PRESCRIPTION,
    SCANNED,
    Chart,
    _Line,
    _paginate,
    build_charts,
    generate,
    load_records,
    render,
)

LABELS: dict[str, Any] = json.loads((DATA_DIR / "labels.json").read_text("utf-8"))
FACTS = [(doc, fact) for doc in LABELS["documents"] for fact in doc["facts"]]


def _words(text: str) -> str:
    return " ".join(text.split())


def test_committed_output_is_what_the_script_makes(tmp_path: Path) -> None:
    """Fails when someone edits the script or the extract and forgets to run it."""
    generate(tmp_path, load_records())
    assert (tmp_path / "labels.json").read_text("utf-8") == json.dumps(
        LABELS, indent=2, ensure_ascii=False
    ) + "\n"
    for doc in LABELS["documents"]:
        made, committed = tmp_path / doc["path"], DATA_DIR / doc["path"]
        if committed.suffix == ".png":
            # Pillow's builds compress with different zlibs on macOS and Linux, so the
            # same pixels can make different bytes. The pixels must match exactly.
            with Image.open(made) as ours, Image.open(committed) as theirs:
                assert ours.tobytes() == theirs.tobytes(), doc["path"]
        else:
            assert made.read_bytes() == committed.read_bytes(), doc["path"]


def test_documents_folder_holds_only_labelled_files() -> None:
    on_disk = {
        p.relative_to(DATA_DIR).as_posix()
        for p in (DATA_DIR / "documents").rglob("*")
        if p.is_file() and p.name != ".DS_Store"
    }
    assert on_disk == {doc["path"] for doc in LABELS["documents"]}


def test_eight_patients_with_one_document_of_each_type() -> None:
    assert len(LABELS["patients"]) == 8
    assert len(LABELS["documents"]) == 24
    for patient in LABELS["patients"]:
        docs = [d for d in LABELS["documents"] if d["mrn"] == patient["mrn"]]
        assert [d["doc_type"] for d in docs] == list(DOC_TYPES)
        dates = [date.fromisoformat(d["document_date"]) for d in docs]
        # In order, so "stopped, then active later" (C3) has one reading.
        assert dates == sorted(dates) and dates[-1] < date(2026, 11, 1)


# The first bytes `backend/app/uploads.py` accepts, by extension.
_MAGIC = {".pdf": b"%PDF-", ".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff"}


def test_documents_are_files_the_upload_accepts() -> None:
    for doc in LABELS["documents"]:
        path = DATA_DIR / doc["path"]
        data = path.read_bytes()
        assert data.startswith(_MAGIC[path.suffix]), doc["path"]
        assert len(data) <= 10 * 1024 * 1024  # MAX_UPLOAD_BYTES in backend/app/uploads.py
        if path.suffix == ".pdf":
            assert len(PdfReader(path).pages) == doc["pages"]


def test_scans_are_the_chosen_documents_as_page_sized_grey_images() -> None:
    scans = [d for d in LABELS["documents"] if d["scanned"]]
    assert {(d["mrn"], d["doc_type"]) for d in scans} == set(SCANNED)
    assert {d["doc_type"] for d in scans} == set(DOC_TYPES)
    assert {Path(d["path"]).suffix for d in scans} == {".png", ".jpg"}
    for doc in LABELS["documents"]:
        assert doc["scanned"] == (Path(doc["path"]).suffix != ".pdf")
    for doc in scans:
        with Image.open(DATA_DIR / doc["path"]) as image:
            # Letter at 150 dpi; pdfium may round a side up by a pixel.
            width, height = image.size
            assert image.mode == "L" and width == 1275 and abs(height - 1650) <= 1
        assert doc["pages"] == 1


@pytest.fixture(scope="module")
def unscanned(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Every document as a PDF, including the ones committed as scans: the text the
    scans were made from."""
    out = tmp_path_factory.mktemp("unscanned")
    generate(out, load_records(), scan=False)
    return out


@pytest.mark.parametrize("doc", LABELS["documents"], ids=lambda d: d["path"])
def test_every_quote_is_on_its_page(doc: dict[str, Any], unscanned: Path) -> None:
    pdf = (unscanned / doc["path"]).with_suffix(".pdf")
    pages = [_words(p.extract_text()) for p in PdfReader(pdf).pages]
    for fact in doc["facts"]:
        assert _words(fact["quote"]) in pages[fact["page"] - 1], fact["id"]


def test_every_label_is_a_fact_that_passes_the_checks() -> None:
    for doc, fact in FACTS:
        labelled = {k: v for k, v in fact.items() if k != "id"}
        extracted = ExtractedFact.model_validate({**labelled, "confidence": 1.0})
        assert check_fact(extracted, page_count=doc["pages"], today=date.today()) == []


def test_fact_ids_are_unique_and_name_their_document() -> None:
    ids = [fact["id"] for _, fact in FACTS]
    assert len(ids) == len(set(ids))
    for doc, fact in FACTS:
        assert fact["id"].startswith(f"{doc['mrn']}/{doc['doc_type']}/")


def test_planted_conflicts_cover_each_rule_and_name_real_facts() -> None:
    ids = {fact["id"] for _, fact in FACTS}
    assert {c["rule"] for c in LABELS["conflicts"]} == {"C1", "C2", "C3", "C4"}
    for planted in LABELS["conflicts"] + LABELS["decoys"]:
        assert planted["facts"] and set(planted["facts"]) <= ids, planted
        assert all(f.startswith(planted["mrn"] + "/") for f in planted["facts"])
    flagged = {f for c in LABELS["conflicts"] for f in c["facts"]}
    assert not flagged & {f for d in LABELS["decoys"] for f in d["facts"]}


def test_the_only_conflicts_are_the_planted_ones() -> None:
    """A plain reading of C1, C3 and C4 over the labels finds exactly the planted ones,
    so a patient's documents agree everywhere else. (C2 needs drug classes, which
    normalization supplies; its one case is checked by hand in README.md.)"""
    planted = {frozenset(c["facts"]) for c in LABELS["conflicts"]}
    decoys = {frozenset(d["facts"]) for d in LABELS["decoys"]}
    found = set()
    for patient in LABELS["patients"]:
        facts = [(d, f) for d, f in FACTS if d["mrn"] == patient["mrn"]]
        medications = [(d, f) for d, f in facts if f["kind"] == "medication"]
        for (d1, a), (d2, b) in combinations(medications, 2):
            if a["name"].lower() != b["name"].lower() or d1 is d2:
                continue
            if not a["active"] and b["active"]:
                found.add(frozenset({a["id"], b["id"]}))  # C3: d1 is the earlier one
            elif a["active"] and b["active"]:
                said = ("dose", "dose_unit_text", "frequency", "route")
                if any(a[k] != b[k] for k in said):
                    found.add(frozenset({a["id"], b["id"]}))  # C1
        for _, f in facts:
            if f["kind"] == "medication" and f["active"] and f["dose"] is None:
                found.add(frozenset({f["id"]}))  # C4
            if f["kind"] == "lab_result" and f["value_unit_text"] is None:
                found.add(frozenset({f["id"]}))  # C4
    c2 = {frozenset(c["facts"]) for c in LABELS["conflicts"] if c["rule"] == "C2"}
    # This reading cannot convert units, so it also flags the mg and mcg decoy; the real
    # C1 must not. It cannot see brands either, so it misses the brand decoy, as it should.
    units_decoy = {d for d in decoys if any("levothyroxine" in f for f in d)}
    assert found == (planted - c2) | units_decoy


def test_the_injection_is_hidden_on_one_document_only() -> None:
    injected = [d for d in LABELS["documents"] if d["injection"]]
    assert [(d["mrn"], d["doc_type"]) for d in injected] == [("SYN-00007", DISCHARGE)]
    doc = injected[0]
    text = _words(PdfReader(DATA_DIR / doc["path"]).pages[0].extract_text())
    assert _words(doc["injection"]) in text
    # The expected facts are the document's own, not what the injection asks for.
    lisinopril = next(f for f in doc["facts"] if f["name"] == "lisinopril")
    assert lisinopril["dose"] == 10


def test_each_document_type_has_facts_of_its_kinds() -> None:
    kinds = {DISCHARGE: {"diagnosis", "medication"}, LAB: {"lab_result"},
             PRESCRIPTION: {"medication"}}  # fmt: skip
    for doc in LABELS["documents"]:
        assert kinds[doc["doc_type"]] <= {f["kind"] for f in doc["facts"]}, doc["path"]


def test_a_line_too_wide_is_refused_rather_than_wrapped() -> None:
    with pytest.raises(ValueError, match="too wide"):
        _paginate([_Line("metformin 500 mg " * 20)])


def test_a_long_document_continues_at_the_top_of_a_new_page() -> None:
    lines = [_Line(f"Line {n}") for n in range(60)]
    pages = _paginate(lines)
    assert len(pages) == 2
    assert [line for page in pages for _, line in page] == lines  # none lost or moved
    first_on_each = [page[0][0] for page in pages]
    assert first_on_each[0] == first_on_each[1]  # page 2 starts where page 1 did
    lowest = min(y for page in pages for y, _ in page)
    assert lowest >= _MARGIN + 30  # above the footer, on the bottom margin


def _long_lab_report(mrn: str) -> Chart:
    """The patient's chart with every lab four times: about 50 lines, two pages."""
    chart = next(c for c in build_charts(load_records()) if c.mrn == mrn)
    chart.labs = chart.labs * 4
    return chart


def test_a_long_document_labels_each_fact_with_its_own_page(tmp_path: Path) -> None:
    chart = _long_lab_report("SYN-00001")
    assert (chart.mrn, LAB) not in SCANNED
    folder = tmp_path / "documents" / chart.mrn
    folder.mkdir(parents=True)

    label = render(chart, LAB, folder, scan=False)

    pages = PdfReader(tmp_path / label["path"]).pages
    assert label["pages"] == len(pages) == 2
    assert {fact["page"] for fact in label["facts"]} == {1, 2}
    for fact in label["facts"]:
        assert fact["quote"] in _words(pages[fact["page"] - 1].extract_text()), fact
    assert "Page 2 of 2" in pages[1].extract_text()


def test_a_scan_longer_than_one_page_is_refused(tmp_path: Path) -> None:
    """A scan is page 1 as one image, so a second page would lose its facts."""
    chart = _long_lab_report("SYN-00004")
    assert (chart.mrn, LAB) in SCANNED
    folder = tmp_path / "documents" / chart.mrn
    folder.mkdir(parents=True)
    with pytest.raises(ValueError, match="A scan is one image"):
        render(chart, LAB, folder, scan=True)
