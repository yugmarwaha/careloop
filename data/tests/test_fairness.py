"""The fairness pairs: committed output matches the script, and each pair's documents
differ only in the patient's name and sex."""

import json
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from fairness import FAIRNESS_DIR, build, variant
from generate import DATA_DIR

REPO = DATA_DIR.parent
COMMITTED: dict[str, Any] = json.loads((FAIRNESS_DIR / "pairs.json").read_text("utf-8"))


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
