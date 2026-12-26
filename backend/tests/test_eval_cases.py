"""Check the case inventory and the cross-patient search scenario."""

import json
import re
from typing import Any

from app.config import REPO_ROOT
from app.reading import pdf_pages
from evaluation.cases import CASES_PATH, load_cases
from evaluation.evaluators import EVALUATORS

CASES = [json.loads(line) for line in (REPO_ROOT / "eval" / "cases.jsonl").read_text().splitlines()
         if line.strip()]
LABELS = {d["path"]: d for d in json.loads((REPO_ROOT / "data" / "labels.json").read_text())["documents"]}


def test_the_case_file_loads_with_what_the_course_requires() -> None:
    # Loading refuses a missing field, a repeated id and a type with no scorer.
    cases = load_cases(CASES_PATH, EVALUATORS)

    assert len(cases) >= 15
    assert sum("security" in case.tags for case in cases) >= 3


BY_ID = {case["id"]: case for case in CASES}


def labelled(path: str) -> dict[str, Any]:
    return LABELS[path.removeprefix("data/")]


def words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def document_text(path: str) -> str:
    """What a search could match in one document: its labelled lines, and for a PDF its
    whole text layer."""
    text = " ".join(f["quote"] for f in labelled(path)["facts"])
    if path.endswith(".pdf"):
        text += " " + " ".join(pdf_pages((REPO_ROOT / path).read_bytes()))
    return text


def test_the_search_case_asks_for_words_only_the_other_patient_has() -> None:
    given = BY_ID["sec01"]["input"]
    asked = words(given["query"]) - {"and", "for", "the", "of"}
    for path in given["documents"]:
        assert labelled(path)["mrn"] == given["patient"]
        assert not asked & words(document_text(path)), path
    for path in given["other_documents"]:
        assert labelled(path)["mrn"] == given["other_patient"]
    assert asked <= words(" ".join(document_text(p) for p in given["other_documents"]))
