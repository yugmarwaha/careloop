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
    DATA_DIR,
    DISCHARGE,
    LAB,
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


@pytest.fixture(scope="module")
def unscanned(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Every document as a PDF, including the ones committed as scans: the text the
    scans were made from."""
    out = tmp_path_factory.mktemp("unscanned")
    generate(out, load_records(), scan=False)
    return out


def test_every_quote_is_on_its_page(unscanned: Path) -> None:
    for doc in LABELS["documents"]:
        pdf = (unscanned / doc["path"]).with_suffix(".pdf")
        pages = [_words(p.extract_text()) for p in PdfReader(pdf).pages]
        for fact in doc["facts"]:
            assert _words(fact["quote"]) in pages[fact["page"] - 1], fact["id"]


def test_every_label_is_a_fact_that_passes_the_checks() -> None:
    for doc, fact in FACTS:
        labelled = {k: v for k, v in fact.items() if k != "id"}
        extracted = ExtractedFact.model_validate({**labelled, "confidence": 1.0})
        assert check_fact(extracted, page_count=doc["pages"], today=date.today()) == []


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


def test_a_line_too_wide_is_refused_rather_than_wrapped() -> None:
    with pytest.raises(ValueError, match="too wide"):
        _paginate([_Line("metformin 500 mg " * 20)])


def _long_lab_report(mrn: str) -> Chart:
    """The patient's chart with every lab four times: about 50 lines, two pages."""
    chart = next(c for c in build_charts(load_records()) if c.mrn == mrn)
    chart.labs = chart.labs * 4
    return chart


def test_a_scan_longer_than_one_page_is_refused(tmp_path: Path) -> None:
    """A scan is page 1 as one image, so a second page would lose its facts."""
    chart = _long_lab_report("SYN-00004")
    assert (chart.mrn, LAB) in SCANNED
    folder = tmp_path / "documents" / chart.mrn
    folder.mkdir(parents=True)
    with pytest.raises(ValueError, match="A scan is one image"):
        render(chart, LAB, folder, scan=True)
