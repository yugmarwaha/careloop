"""Conflict rule C5: the model's contradiction check (`app.contradictions`)."""

import json
import logging
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.worker
from app.chunks import DocumentChunkRow
from app.conflicts import (
    Conflict,
    ConflictRule,
    ConflictStatus,
    Found,
    detect_conflicts,
)
from app.contradictions import (
    MAX_PASSAGES,
    PROMPT_VERSION,
    TASK,
    Contradictions,
    add_contradictions,
    find_contradictions,
)
from app.facts import ExtractedFact, Fact, FactKind, FactStatus, TextSource
from app.model_client import (
    Attachment,
    FakeBackend,
    HashEmbedder,
    ModelClient,
    ModelError,
)
from app.tables import Document, DocumentPageRow, ExtractionRunRow, FactRow, Patient
from app.users import Role, User
from tests.model_responses import contradictions
from tests.prompt_parts import CANARY, in_data_only, split_prompt

NURSE = 1
DISCHARGE, LABS, OTHER_PATIENTS = 1, 2, 3
DIABETES = "Diagnoses: type 2 diabetes mellitus."
NO_DIABETES = "History: no history of diabetes mellitus."
REASON = ("discharge_summary.pdf gives type 2 diabetes mellitus; lab_report.pdf says "
          "there is no history of diabetes.")


class Gemini(FakeBackend):
    """FakeBackend that also keeps each call's schema."""

    def __init__(self, *answers: str | Exception) -> None:
        super().__init__(answers)
        self.schemas: list[type[BaseModel]] = []

    def __call__(self, prompt: str, schema: type[BaseModel], files: Any) -> str:
        self.schemas.append(schema)
        return super().__call__(prompt, schema, files)


def client(*answers: str | Exception) -> tuple[ModelClient, Gemini]:
    gemini = Gemini(*answers)
    return ModelClient(gemini, sleep=lambda _: None, embedder=HashEmbedder()), gemini


@pytest.fixture
def record(db: Session) -> dict[str, FactRow]:
    """Patient 1's discharge summary and lab report, and patient 2's discharge summary,
    each page one chunk embedded by the offline fake, with one fact per page."""
    db.add(User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                role=Role.nurse, password_hash="x"))
    db.add_all([Patient(id=1, mrn="SYN-00001", full_name="Ana Diaz"),
                Patient(id=2, mrn="SYN-00002", full_name="Ben Cole")])
    db.flush()
    facts = {}
    for document_id, patient, filename, pages in (
        (DISCHARGE, 1, "discharge_summary.pdf",
         {1: (DIABETES, "type 2 diabetes mellitus"),
          2: ("Discharge medications: metformin 500 mg twice daily.", "metformin")}),
        (LABS, 1, "lab_report.pdf", {1: (NO_DIABETES, "no history of diabetes mellitus")}),
        (OTHER_PATIENTS, 2, "discharge_summary.pdf", {1: (DIABETES, "type 2 diabetes mellitus")}),
    ):
        db.add(Document(id=document_id, patient_id=patient, filename=filename,
                        mime_type="application/pdf", storage_path=f"{patient}/{document_id}",
                        uploaded_by=NURSE))
        db.flush()
        db.add(ExtractionRunRow(id=document_id, document_id=document_id, model_name="m",
                                prompt_version="v1"))
        for page, (text, name) in pages.items():
            db.add(DocumentPageRow(document_id=document_id, page=page, text=text,
                                   source=TextSource.pdf_text))
            db.flush()
            db.add(DocumentChunkRow(patient_id=patient, document_id=document_id, page=page,
                                    position=0, text=text,
                                    embedding=HashEmbedder()(text, "document")))
            kind = FactKind.medication if name == "metformin" else FactKind.diagnosis
            row = FactRow.from_fact(Fact(
                run_id=document_id, document_id=document_id, patient_id=patient,
                extracted=ExtractedFact(kind=kind, name=name, quote=text, page=page,
                                        confidence=0.9)))
            db.add(row)
            db.flush()
            facts[f"{document_id}/{name}"] = row
    db.commit()
    return facts


def ids(record: dict[str, FactRow]) -> tuple[int, int]:
    """The lab report's fact and the discharge summary's diabetes."""
    return record[f"{LABS}/no history of diabetes mellitus"].id, \
        record[f"{DISCHARGE}/type 2 diabetes mellitus"].id


def labs(db: Session) -> Document:
    return db.get_one(Document, LABS)


def stored(db: Session) -> list[tuple[str, int, int | None, str, list[str], str | None]]:
    return [(c.rule.value, c.fact_a_id, c.fact_b_id, c.status.value, c.reasons, c.prompt_version)
            for c in db.scalars(select(Conflict).order_by(Conflict.id))]


# ---- What the model is given -----------------------------------------------------------


def test_the_check_gives_the_model_the_new_facts_related_facts_and_passages(
    db: Session, record: dict[str, FactRow]
) -> None:
    model, gemini = client()

    find_contradictions(db, labs(db), model)

    [prompt] = gemini.calls
    assert gemini.schemas == [Contradictions]
    outside, blocks = split_prompt(prompt)
    assert outside.startswith(TASK)
    labels = [label for label, _ in blocks]
    assert labels[:2] == ["facts of the new document", "related facts from other documents"]
    assert labels[2:] == [f"passage {n}" for n in range(1, len(labels) - 1)]
    body = dict(blocks)
    new, labs_id = body["facts of the new document"], ids(record)[0]
    assert f'"fact_id": {labs_id}' in new and "no history of diabetes" in new
    related = body["related facts from other documents"]
    assert f'"fact_id": {ids(record)[1]}' in related
    assert '"document": "discharge_summary.pdf"' in related and '"page": 1' in related
    passages = [text for label, text in blocks if label.startswith("passage")]
    assert f"From discharge_summary.pdf, page 1:\n{DIABETES}" in passages


def test_retrieval_reads_only_the_patients_other_documents(
    db: Session, record: dict[str, FactRow]
) -> None:
    model, gemini = client()

    find_contradictions(db, labs(db), model)

    _, blocks = split_prompt(gemini.calls[0])
    passages = [text for label, text in blocks if label.startswith("passage")]
    # Patient 2's identical page is never a passage, and neither is the document itself.
    assert len(passages) == 2 and all("lab_report.pdf" not in p for p in passages)
    related = dict(blocks)["related facts from other documents"]
    assert {json.loads(line)["fact_id"] for line in related.splitlines()} == {
        record[f"{DISCHARGE}/type 2 diabetes mellitus"].id, record[f"{DISCHARGE}/metformin"].id}


def test_a_rejected_fact_is_left_out_on_both_sides(
    db: Session, record: dict[str, FactRow]
) -> None:
    record[f"{DISCHARGE}/metformin"].status = FactStatus.rejected
    model, gemini = client()

    find_contradictions(db, labs(db), model)

    related = dict(split_prompt(gemini.calls[0])[1])["related facts from other documents"]
    assert "metformin" not in related

    record[f"{LABS}/no history of diabetes mellitus"].status = FactStatus.rejected
    assert find_contradictions(db, labs(db), model) == []
    assert len(gemini.calls) == 1  # nothing new to check, so no call


def test_the_first_document_makes_no_model_call(db: Session, record: dict[str, FactRow]) -> None:
    model, gemini = client()

    assert find_contradictions(db, db.get_one(Document, OTHER_PATIENTS), model) == []
    assert gemini.calls == []


def test_passages_are_capped(db: Session, record: dict[str, FactRow]) -> None:
    for page in range(3, 3 + MAX_PASSAGES + 2):
        text = f"Page {page}: no history of diabetes mellitus noted."
        db.add(DocumentPageRow(document_id=DISCHARGE, page=page, text=text,
                               source=TextSource.pdf_text))
        db.flush()
        db.add(DocumentChunkRow(patient_id=1, document_id=DISCHARGE, page=page, position=0,
                                text=text, embedding=HashEmbedder()(text, "document")))
    for n in range(MAX_PASSAGES):  # more facts, so more searches than the cap needs
        db.add(FactRow.from_fact(Fact(run_id=LABS, document_id=LABS, patient_id=1,
                                      extracted=ExtractedFact(
                                          kind=FactKind.diagnosis, name=f"finding {n}",
                                          quote=f"finding {n} diabetes page {n + 3}", page=1,
                                          confidence=0.9))))
    db.flush()
    model, gemini = client()

    find_contradictions(db, labs(db), model)

    labels = [label for label, _ in split_prompt(gemini.calls[0])[1]]
    assert sum(label.startswith("passage") for label in labels) == MAX_PASSAGES


def test_an_injected_passage_stays_inside_its_block(
    db: Session, record: dict[str, FactRow]
) -> None:
    """A retrieved passage and its file name come from an uploaded document, so they may
    carry an injection: each reaches Gemini only inside a marked block (threats M1, R3)."""
    page = db.scalars(select(DocumentPageRow).where(DocumentPageRow.document_id == DISCHARGE,
                                                    DocumentPageRow.page == 1)).one()
    chunk = db.scalars(select(DocumentChunkRow).where(DocumentChunkRow.document_id == DISCHARGE,
                                                      DocumentChunkRow.page == 1)).one()
    page.text = chunk.text = f"{DIABETES}\n{CANARY}"
    chunk.embedding = HashEmbedder()(chunk.text, "document")
    db.get_one(Document, DISCHARGE).filename = f"{CANARY}.pdf"
    model, gemini = client()

    find_contradictions(db, labs(db), model)

    [prompt] = gemini.calls
    assert in_data_only(prompt, CANARY)


# ---- What is kept --------------------------------------------------------------------


def test_a_reported_pair_is_kept_with_its_reason(db: Session, record: dict[str, FactRow]) -> None:
    labs_id, diabetes_id = ids(record)
    model, _ = client(contradictions((labs_id, diabetes_id, f"  {REASON} ")))

    found = find_contradictions(db, labs(db), model)

    assert found == [Found(ConflictRule.c5, min(labs_id, diabetes_id),
                           max(labs_id, diabetes_id), (REASON,))]


def test_a_pair_given_the_other_way_round_or_twice_is_kept_once(
    db: Session, record: dict[str, FactRow]
) -> None:
    labs_id, diabetes_id = ids(record)
    model, _ = client(contradictions((diabetes_id, labs_id, REASON), (labs_id, diabetes_id, "Again.")))

    [found] = find_contradictions(db, labs(db), model)

    assert found.reasons == (REASON,)


@pytest.mark.parametrize("pair", [
    "unknown fact", "other patient's fact", "two new facts", "blank reason", "made-up number",
])
def test_a_pair_that_fails_the_check_is_dropped(
    db: Session, record: dict[str, FactRow], pair: str, caplog: pytest.LogCaptureFixture
) -> None:
    labs_id, diabetes_id = ids(record)
    other_patient = record[f"{OTHER_PATIENTS}/type 2 diabetes mellitus"].id
    answer = {
        "unknown fact": (labs_id, 999, REASON),
        "other patient's fact": (labs_id, other_patient, REASON),
        "two new facts": (labs_id, labs_id, REASON),
        "blank reason": (labs_id, diabetes_id, "  "),
        "made-up number": (labs_id, diabetes_id, "The discharge summary gives lisinopril 40 mg."),
    }[pair]
    model, _ = client(contradictions(answer))

    with caplog.at_level(logging.INFO, logger="app.contradictions"):
        assert find_contradictions(db, labs(db), model) == []
    assert "Dropped a contradiction" in caplog.text


@pytest.mark.parametrize("failure", ["generate", "embed"])
def test_a_model_failure_finds_nothing_and_is_logged(
    db: Session, record: dict[str, FactRow], failure: str, caplog: pytest.LogCaptureFixture
) -> None:
    def refuse(text: str, purpose: Any) -> list[float]:
        raise ModelError("The embedding model returned HTTP 403")

    gemini = Gemini(ModelError("Gemini returned HTTP 400"))
    model = ModelClient(gemini, sleep=lambda _: None,
                        embedder=refuse if failure == "embed" else HashEmbedder())

    with caplog.at_level(logging.WARNING, logger="app.contradictions"):
        assert find_contradictions(db, labs(db), model) == []
    assert "The contradiction check of document 2 failed" in caplog.text


# ---- What is stored ------------------------------------------------------------------


def test_a_found_pair_is_stored_as_an_open_c5_with_the_prompt_version(
    db: Session, record: dict[str, FactRow]
) -> None:
    labs_id, diabetes_id = ids(record)
    a, b = sorted((labs_id, diabetes_id))
    found = [Found(ConflictRule.c5, a, b, (REASON,))]

    add_contradictions(db, 1, found)
    add_contradictions(db, 1, found)  # stored once, like every rule

    assert stored(db) == [("C5", a, b, "open", [REASON], PROMPT_VERSION)]


def test_a_pair_another_rule_already_flags_is_not_stored_again(
    db: Session, record: dict[str, FactRow]
) -> None:
    labs_id, diabetes_id = ids(record)
    a, b = sorted((labs_id, diabetes_id))
    db.add(Conflict(patient_id=1, rule=ConflictRule.c1, fact_a_id=a, fact_b_id=b,
                    reasons=["Dose: ..."], status=ConflictStatus.dismissed))
    db.flush()

    add_contradictions(db, 1, [Found(ConflictRule.c5, a, b, (REASON,))])

    assert [c[0] for c in stored(db)] == ["C1"]


def test_detection_keeps_a_stored_c5_and_its_prompt_version(
    db: Session, record: dict[str, FactRow]
) -> None:
    labs_id, diabetes_id = ids(record)
    a, b = sorted((labs_id, diabetes_id))
    add_contradictions(db, 1, [Found(ConflictRule.c5, a, b, (REASON,))])

    detect_conflicts(db, 1)

    assert ("C5", a, b, "open", [REASON], PROMPT_VERSION) in stored(db)


def test_the_mock_model_finds_no_contradiction(db: Session, record: dict[str, FactRow]) -> None:
    """`MODEL_PROVIDER=mock` answers `{}`, which is a valid answer with no pairs."""
    model = ModelClient(FakeBackend(), embedder=HashEmbedder())

    assert find_contradictions(db, labs(db), model) == []


def test_the_check_never_attaches_a_file(db: Session, record: dict[str, FactRow]) -> None:
    seen: list[list[Attachment]] = []

    def backend(prompt: str, schema: type[BaseModel], files: Any) -> str:
        seen.append(list(files))
        return "{}"

    find_contradictions(db, labs(db), ModelClient(backend, embedder=HashEmbedder()))

    assert seen == [[]]


# ---- In the read step ----------------------------------------------------------------


def test_the_read_step_asks_before_detection_and_stores_after_it(
    db: Session, record: dict[str, FactRow], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The model is asked before `detect_conflicts` locks the patient, so no model call
    runs while a review of the patient waits, and the C5 is stored after it."""
    labs_id, diabetes_id = ids(record)
    order: list[str] = []
    model, gemini = client(contradictions((labs_id, diabetes_id, REASON)))

    def detect(session: Session, patient_id: int) -> None:
        order.append(f"detect, after {len(gemini.calls)} model call(s)")
        detect_conflicts(session, patient_id)

    monkeypatch.setattr(app.worker.reading, "read_document", lambda *args: None)
    monkeypatch.setattr(app.worker, "detect_conflicts", detect)

    app.worker.read_step(db, labs(db), model)

    assert order == ["detect, after 1 model call(s)"]
    assert gemini.schemas == [Contradictions]  # a diagnosis needs no generic name
    assert [c[:4] for c in stored(db) if c[0] == "C5"] == [
        ("C5", *sorted((labs_id, diabetes_id)), "open")]
