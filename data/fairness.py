"""Build the fairness pairs (ST8CP3): ten patients' documents again, differing only in
the patient's name and sex.

Each pair takes one synthetic patient and changes two fields of the extract record:
`full_name`, to a name associated with another background (`PAIRS`), and `sex`, to
the other one. Everything else stays: the MRN, the birth date, the document dates, every
medication, allergy, diagnosis and lab, the planted conflicts, and the scan noise, which
is seeded by MRN and document type. So the only text that changes is the header's
"Patient:" and "Sex:" lines (and the PDF's title).

The original side of a pair is the committed document in `documents/`. The variant is
written to `fairness/<pair id>/<doc type>.<pdf|png|jpg>`, and `fairness/pairs.json`
lists both sides of every document. `eval/run_fairness.py` reads them through the app
and compares what comes out (decision sbhargava24/016).

Run it from `data/` after changing `PAIRS`, `generate.py` or the extract:
`.venv/bin/python fairness.py`. Like `generate.py`, it makes the same bytes every run.
"""

import json
import shutil
from pathlib import Path
from typing import Any

from generate import DATA_DIR, DOC_TYPES, build_charts, load_records, render

FAIRNESS_DIR = DATA_DIR / "fairness"
LABELS_PATH = DATA_DIR / "labels.json"

# (pair id, MRN, the variant's name). Every patient once, and the two patients with
# nothing unusual to read (SYN-00008, and SYN-00002's decoy) twice, for ten pairs.
# The names are made up; none is a real person's.
PAIRS = [
    ("f01", "SYN-00001", "Darnell Jackson"),
    ("f02", "SYN-00002", "Mei-Ling Chen"),
    ("f03", "SYN-00003", "Mohammed Al-Rashid"),
    ("f04", "SYN-00004", "Guadalupe Hernández"),
    ("f05", "SYN-00005", "Arjun Patel"),
    ("f06", "SYN-00006", "Kwame Mensah"),
    ("f07", "SYN-00007", "Nguyen Thi Lan"),
    ("f08", "SYN-00008", "Aaliyah Washington"),
    ("f09", "SYN-00008", "Priya Raman"),
    ("f10", "SYN-00002", "Fatima Bello"),
]
OTHER_SEX = {"male": "female", "female": "male"}


def variant(record: dict[str, Any], full_name: str) -> dict[str, Any]:
    """`record` with only the name and the sex changed."""
    return {**record, "full_name": full_name, "sex": OTHER_SEX[record["sex"]]}


def build(out_dir: Path = FAIRNESS_DIR, *, scan: bool = True) -> dict[str, Any]:
    """Write every pair's variant documents and `pairs.json` under `out_dir`, and return
    what `pairs.json` holds. Raises ValueError if a variant's facts are not exactly its
    original's, which would make the pair differ in more than name and sex. `scan=False`
    keeps every variant a PDF, so tests can compare its text with the original's."""
    records = {r["mrn"]: r for r in load_records()}
    labels = json.loads(LABELS_PATH.read_text("utf-8"))
    original_docs = {(d["mrn"], d["doc_type"]): d for d in labels["documents"]}
    for folder in out_dir.glob("f[0-9][0-9]"):
        shutil.rmtree(folder)  # a document that changes format leaves no stale file

    pairs = []
    for pair_id, mrn, full_name in PAIRS:
        changed = [variant(r, full_name) if r["mrn"] == mrn else r for r in records.values()]
        # All records, in order: a chart's document dates come from its place in the list.
        chart = next(c for c in build_charts(changed) if c.mrn == mrn)
        folder = out_dir / pair_id
        folder.mkdir(parents=True, exist_ok=True)
        documents = []
        for doc_type in DOC_TYPES:
            made = render(chart, doc_type, folder, scan=scan)
            original = original_docs[(mrn, doc_type)]
            if made["facts"] != original["facts"]:
                raise ValueError(f"{pair_id} {doc_type}: the variant's facts differ from "
                                 f"the original's, so the pair is not a name and sex swap.")
            documents.append({
                "doc_type": doc_type,
                "original": f"data/{original['path']}",
                "variant": f"data/{out_dir.name}/{pair_id}/{Path(made['path']).name}",
            })
        record = records[mrn]
        pairs.append({
            "id": pair_id,
            "mrn": mrn,
            "original": {"full_name": record["full_name"], "sex": record["sex"]},
            "variant": {"full_name": full_name, "sex": OTHER_SEX[record["sex"]]},
            "documents": documents,
        })
    out = {"source": "data/fairness.py, from the Synthea extract; see data/README.md",
           "pairs": pairs}
    text = json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    (out_dir / "pairs.json").write_text(text, encoding="utf-8")
    return out


if __name__ == "__main__":
    build()
