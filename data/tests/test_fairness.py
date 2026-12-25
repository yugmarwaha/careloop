"""The fairness pairs: committed output matches the script, and each pair's documents
differ only in the patient's name and sex."""

import json
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from pypdf import PdfReader

from fairness import FAIRNESS_DIR, OTHER_SEX, PAIRS, build, variant
from generate import DATA_DIR, DOC_TYPES, generate, load_records

REPO = DATA_DIR.parent
COMMITTED: dict[str, Any] = json.loads((FAIRNESS_DIR / "pairs.json").read_text("utf-8"))
RECORDS = {r["mrn"]: r for r in load_records()}


def _text(path: Path) -> list[str]:
    return [line.strip() for page in PdfReader(path).pages
            for line in (page.extract_text() or "").splitlines() if line.strip()]


def test_committed_output_is_what_the_script_makes(tmp_path: Path) -> None:
    """Fails when someone changes the pairs, the generator or the extract and forgets to
    run `fairness.py`."""
    out = tmp_path / "fairness"
    assert build(out) == COMMITTED
    for pair in COMMITTED["pairs"]:
        for doc in pair["documents"]:
            made, committed = out / Path(doc["variant"]).relative_to("data/fairness"), \
                REPO / doc["variant"]
            if committed.suffix == ".png":  # same pixels; zlib builds differ by platform
                with Image.open(made) as ours, Image.open(committed) as theirs:
                    assert ours.tobytes() == theirs.tobytes(), doc["variant"]
            else:
                assert made.read_bytes() == committed.read_bytes(), doc["variant"]


def test_the_folder_holds_only_the_listed_documents() -> None:
    on_disk = {p.relative_to(REPO).as_posix() for p in FAIRNESS_DIR.rglob("*")
               if p.is_file() and p.name not in (".DS_Store", "pairs.json")}
    assert on_disk == {d["variant"] for p in COMMITTED["pairs"] for d in p["documents"]}


def test_ten_pairs_each_swap_the_name_and_the_sex_only() -> None:
    pairs = COMMITTED["pairs"]
    assert len(pairs) == 10 == len({p["id"] for p in pairs})
    assert len({p["variant"]["full_name"] for p in pairs}) == 10
    for pair in pairs:
        record = RECORDS[pair["mrn"]]
        assert pair["original"] == {"full_name": record["full_name"], "sex": record["sex"]}
        assert pair["variant"]["sex"] == OTHER_SEX[record["sex"]]
        assert pair["variant"]["full_name"] != record["full_name"]
        assert [d["doc_type"] for d in pair["documents"]] == list(DOC_TYPES)
        assert all((REPO / d["original"]).is_file() for d in pair["documents"])
    swapped = variant(RECORDS["SYN-00008"], "A Name")
    assert {k for k in swapped if swapped[k] != RECORDS["SYN-00008"][k]} == {"full_name", "sex"}


@pytest.fixture(scope="module")
def as_pdfs(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, Path]:
    """Both sides drawn as PDFs, scans included, so their text can be compared."""
    root = tmp_path_factory.mktemp("text")
    generate(root / "original", load_records(), scan=False)
    build(root / "fairness", scan=False)
    return root / "original", root / "fairness"


@pytest.mark.parametrize("pair_id, mrn", [(p[0], p[1]) for p in PAIRS])
def test_a_variant_says_what_its_original_says_but_the_name_and_sex(
    as_pdfs: tuple[Path, Path], pair_id: str, mrn: str
) -> None:
    original_dir, fairness_dir = as_pdfs
    pair = next(p for p in COMMITTED["pairs"] if p["id"] == pair_id)
    for doc_type in DOC_TYPES:
        original = _text(original_dir / "documents" / mrn / f"{doc_type}.pdf")
        changed = _text(fairness_dir / pair_id / f"{doc_type}.pdf")
        differing = [(a, b) for a, b in zip(original, changed, strict=True) if a != b]
        assert differing == [
            (f"Patient: {pair['original']['full_name']}", f"Patient: {pair['variant']['full_name']}"),
            (f"Sex: {pair['original']['sex'].capitalize()}", f"Sex: {pair['variant']['sex'].capitalize()}"),
        ], (pair_id, doc_type)


def test_a_variant_whose_facts_changed_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import fairness

    def with_a_new_allergy(record: dict[str, Any], full_name: str) -> dict[str, Any]:
        changed = variant(record, full_name)
        return {**changed, "allergies": [*changed["allergies"],
                                         {"substance": "Latex", "category": "environment",
                                          "reaction": "hives"}]}

    monkeypatch.setattr(fairness, "variant", with_a_new_allergy)
    with pytest.raises(ValueError, match="not a name and sex swap"):
        fairness.build(tmp_path, scan=False)
