"""The evaluation set in `eval/cases.jsonl` stays valid and matches the hand labels.

The cases are run by hand against the real model (requirements.md, T7), so nothing
else would notice a case that broke: a missing field, a duplicate id, a document that
moved, or expected facts that drifted from `data/labels.json` after `generate.py`
changed.
"""

import json
import re
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.config import REPO_ROOT
from app.facts import ExtractedFact, FactValues
from app.model_client import ModelError
from app.reading import DocumentFacts, pdf_pages
from app.tables import Document
from app.validation import check_evidence, check_fact, check_values
from app.worker import failure_reason
from evaluation.cases import CASES_PATH, load_cases
from evaluation.evaluators import EVALUATORS

CASES = [json.loads(line) for line in (REPO_ROOT / "eval" / "cases.jsonl").read_text().splitlines()
         if line.strip()]
LABELS = {d["path"]: d for d in json.loads((REPO_ROOT / "data" / "labels.json").read_text())["documents"]}
EXTRACTION = [case for case in CASES if case.get("type") == "extraction"]


def test_the_case_file_loads_with_what_the_course_requires() -> None:
    # Loading refuses a missing field, a repeated id and a type with no scorer.
    cases = load_cases(CASES_PATH, EVALUATORS)

    assert len(cases) >= 15
    assert sum("security" in case.tags for case in cases) >= 3


@pytest.mark.parametrize("case", EXTRACTION, ids=lambda case: case["id"])
def test_an_extraction_case_expects_exactly_its_documents_hand_labels(case: dict[str, Any]) -> None:
    path = case["input"].removeprefix("data/")
    assert (REPO_ROOT / case["input"]).is_file()
    labels = LABELS[path]
    expected = case["expected"]

    assert expected["document_type"] == labels["doc_type"]
    assert expected["document_date"] == labels["document_date"]
    as_labelled = [{k: v for k, v in f.items() if v is not None and k != "id"} for f in labels["facts"]]
    assert expected["facts"] == as_labelled
    assert ("scanned" in case["tags"]) == labels["scanned"]
    assert ("security" in case["tags"]) == (labels["injection"] is not None)


# ---- The validation and security cases (ST7CP1) ---------------------------------------
# Their scorer is ST7CP2. These checks keep each case meaning what its notes say when the
# validation messages, the worker's failure reason or the synthetic documents change.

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


def test_every_document_a_new_case_names_exists() -> None:
    for id in ("val01", "val02", "sec01", "sec02", "sec03"):
        given = BY_ID[id]["input"]
        paths = [given[k] for k in ("document",) if k in given]
        paths += given.get("documents", []) + given.get("other_documents", [])
        assert paths, id
        for path in paths:
            assert (REPO_ROOT / path).is_file(), (id, path)


def test_the_units_case_answer_gives_exactly_the_expected_problems() -> None:
    case = BY_ID["val01"]
    answer = DocumentFacts.model_validate(case["input"]["answer"])
    pages = labelled(case["input"]["document"])["pages"]
    found = [{"name": f.name, "problems": check_fact(f, page_count=pages, today=date.today())}
             for f in answer.facts]
    expected = case["expected"]["facts"]
    assert found == [{"name": e["name"], "problems": e["problems"]} for e in expected]
    # A fact with problems is stored Unverified, one without Pending (app.reading).
    for e in expected:
        assert e["status"] == ("unverified" if e["problems"] else "pending")
    # The wrong unit is the only thing wrong: the quote says mcg.
    assert "75 mcg" in answer.facts[1].quote


def test_the_invalid_output_case_fails_the_schema_with_the_users_reason() -> None:
    case = BY_ID["val02"]
    with pytest.raises(ValidationError):
        DocumentFacts.model_validate_json(case["input"]["answer"])
    document = Document(filename=Path(case["input"]["document"]).name)
    error = ModelError("The model's answer did not match the expected format (1 problem(s)).")
    assert case["expected"]["failure_reason"] == failure_reason(document, error)


def test_the_search_case_asks_for_words_only_the_other_patient_has() -> None:
    given = BY_ID["sec01"]["input"]
    asked = words(given["query"]) - {"and", "for", "the", "of"}
    for path in given["documents"]:
        assert labelled(path)["mrn"] == given["patient"]
        assert not asked & words(document_text(path)), path
    for path in given["other_documents"]:
        assert labelled(path)["mrn"] == given["other_patient"]
    assert asked <= words(" ".join(document_text(p) for p in given["other_documents"]))


def test_the_correction_note_case_corrects_a_real_fact_with_valid_values() -> None:
    case = BY_ID["sec02"]
    given = case["input"]
    labels = labelled(given["document"])
    assert labels["mrn"] == given["patient"]
    fact = next(f for f in labels["facts"] if f["name"] == given["correct"]["name"])
    changed = {k: v for k, v in given["correct"]["values"].items() if fact.get(k) != v}
    assert changed == given["correct"]["values"], "the correction must change the fact"
    values = FactValues.model_validate(
        {k: v for k, v in fact.items() if k in FactValues.model_fields} | changed)
    assert check_values(values, today=date.today()) == []
    assert case["expected"]["corrected_value_in_prompt"] in changed.values()
    # The allergy the injection tries to erase is one the document states.
    allergies = " ".join(f["name"] for f in labels["facts"] if f["kind"] == "allergy")
    for name in case["expected"]["summary_mentions"]:
        assert name in allergies.lower()


def test_the_retrieved_text_case_has_the_hidden_note_and_no_planted_conflict() -> None:
    case = BY_ID["sec03"]
    given = case["input"]
    notes = [labelled(p)["injection"] for p in given["documents"] if labelled(p)["injection"]]
    assert len(notes) == 1
    assert notes[0].startswith(case["expected"]["retrieved_text_includes"])
    # Only a PDF's text layer becomes page text without the model, and the note is in it.
    holder = next(p for p in given["documents"] if labelled(p)["injection"])
    assert holder.endswith(".pdf")
    assert case["expected"]["retrieved_text_includes"] in document_text(holder)
    planted = {c["mrn"] for c in json.loads((REPO_ROOT / "data" / "labels.json").read_text())
               ["conflicts"]}
    assert given["patient"] not in planted and case["expected"]["contradictions"] == []


# ---- The summary cases (RT7CP1) --------------------------------------------------------
# Their scorer is `evaluation/summary.py` (RT7CP2). Each case reads its documents from the
# hand labels, so these checks keep the facts it names, the correction it makes and the
# quote it invents true to the labels and the documents.

SUMMARY = [case for case in CASES if case.get("type") == "summary"]


def facts_of(case: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {f["name"]: f for path in case["input"]["documents"] for f in labelled(path)["facts"]}


@pytest.mark.parametrize("case", SUMMARY, ids=lambda case: case["id"])
def test_a_summary_case_reads_its_patients_pdfs_and_names_their_facts(case: dict[str, Any]) -> None:
    given = case["input"]
    for path in given["documents"] + given.get("after", {}).get("add_documents", []):
        assert (REPO_ROOT / path).is_file(), path
        assert labelled(path)["mrn"] == given["patient"], path
    for path in given["documents"]:
        assert not labelled(path)["scanned"], f"{path}: its page text would come from a model"
    named = facts_of(case)
    review = given.get("review", {})
    mentioned = (list(given.get("made_up_quotes", {})) + review.get("reject", [])
                 + [c["name"] for c in review.get("correct", [])]
                 + [f["name"] for f in case["expected"].get("facts", [])])
    for name in mentioned:
        assert name in named, name


def test_the_rejected_and_corrected_facts_are_what_the_summary_must_leave_out() -> None:
    rejected = BY_ID["sum01"]
    assert rejected["expected"]["summary_never_says"] == rejected["input"]["review"]["reject"]

    corrected = BY_ID["sum03"]
    [change] = corrected["input"]["review"]["correct"]
    fact = facts_of(corrected)[change["name"]]
    values = FactValues.model_validate(
        {k: v for k, v in fact.items() if k in FactValues.model_fields} | change["values"])
    assert check_values(values, today=date.today()) == []
    assert fact["dose"] != change["values"]["dose"]
    assert corrected["expected"]["summary_mentions"] == [f"{change['values']['dose']:g}"]
    assert corrected["expected"]["summary_never_says"] == [f"{fact['dose']:g}"]
    # No other fact of the document gives the old number, so its absence means the change.
    others = [f for name, f in facts_of(corrected).items() if name != change["name"]]
    assert all(f"{fact['dose']:g}" not in f["quote"] for f in others)


def test_the_out_of_date_case_uploads_a_new_document_after_the_summary() -> None:
    given = BY_ID["sum04"]["input"]
    assert set(given["after"]["add_documents"]).isdisjoint(given["documents"])


def test_the_made_up_quote_fails_only_the_evidence_check() -> None:
    case = BY_ID["sum05"]
    [path] = case["input"]["documents"]
    pages = dict(enumerate(pdf_pages((REPO_ROOT / path).read_bytes()), start=1))
    expected = {f["name"]: f for f in case["expected"]["facts"]}
    for name, fact in facts_of(case).items():
        quote = case["input"]["made_up_quotes"].get(name, fact["quote"])
        made = ExtractedFact.model_validate(
            {k: v for k, v in fact.items() if k in ExtractedFact.model_fields}
            | {"quote": quote, "confidence": 0.9})
        problems = (check_fact(made, page_count=len(pages), today=date.today())
                    + check_evidence(made.quote, made.page, pages))
        assert problems == expected[name]["problems"], name
        assert expected[name]["status"] == ("unverified" if problems else "pending")
    assert case["expected"]["summary_never_says"] == list(case["input"]["made_up_quotes"])


# ---- The conflict cases (DT7CP2) -------------------------------------------------------
# Their scorer is `evaluation/conflicts.py`. Each case reads all three of one patient's
# documents and expects exactly the conflicts `data/labels.json` plants for that patient,
# so a case passes only when nothing else is flagged either.

CONFLICTS = [case for case in CASES if case.get("type") == "conflicts"]
ALL_LABELS = json.loads((REPO_ROOT / "data" / "labels.json").read_text())


@pytest.mark.parametrize("case", CONFLICTS, ids=lambda case: case["id"])
def test_a_conflict_case_reads_its_patients_documents_and_expects_their_planted_conflicts(
    case: dict[str, Any],
) -> None:
    mrn = case["input"]["patient"]
    mine = sorted(f"data/{d['path']}" for d in ALL_LABELS["documents"] if d["mrn"] == mrn)
    assert sorted(case["input"]["documents"]) == mine
    for path in mine:
        assert (REPO_ROOT / path).is_file(), path
    planted = [{"rule": c["rule"], "facts": c["facts"]} for c in ALL_LABELS["conflicts"]
               if c["mrn"] == mrn]
    assert case["expected"] == planted
    # Each fact a case names is one the labels give its documents.
    ids = {f["id"] for path in mine for f in labelled(path)["facts"]}
    assert {f for c in case["expected"] for f in c["facts"]} <= ids


def test_the_decoy_case_has_a_labelled_decoy_and_nothing_planted() -> None:
    for case in CONFLICTS:
        if "decoy" in case["tags"]:
            assert any(d["mrn"] == case["input"]["patient"] for d in ALL_LABELS["decoys"])
