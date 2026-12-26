"""Conflict rule C5: the model's contradiction check (`app.contradictions`)."""

import json
import logging
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.chunks import DocumentChunkRow
from app.contradictions import find_contradictions
from app.facts import ExtractedFact, Fact, FactKind, TextSource
from app.model_client import (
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


class FakeModel(FakeBackend):
    """FakeBackend that also keeps each call's schema."""

    def __init__(self, *answers: str | Exception) -> None:
        super().__init__(answers)
        self.schemas: list[type[BaseModel]] = []

    def __call__(self, prompt: str, schema: type[BaseModel], files: Any) -> str:
        self.schemas.append(schema)
        return super().__call__(prompt, schema, files)


def client(*answers: str | Exception) -> tuple[ModelClient, FakeModel]:
    llm = FakeModel(*answers)
    return ModelClient(llm, sleep=lambda _: None, embedder=HashEmbedder()), llm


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


def test_retrieval_reads_only_the_patients_other_documents(
    db: Session, record: dict[str, FactRow]
) -> None:
    model, llm = client()

    find_contradictions(db, labs(db), model)

    _, blocks = split_prompt(llm.calls[0])
    passages = [text for label, text in blocks if label.startswith("passage")]
    # Patient 2's identical page is never a passage, and neither is the document itself.
    assert len(passages) == 2 and all("lab_report.pdf" not in p for p in passages)
    related = dict(blocks)["related facts from other documents"]
    assert {json.loads(line)["fact_id"] for line in related.splitlines()} == {
        record[f"{DISCHARGE}/type 2 diabetes mellitus"].id, record[f"{DISCHARGE}/metformin"].id}


def test_an_injected_passage_stays_inside_its_block(
    db: Session, record: dict[str, FactRow]
) -> None:
    """A retrieved passage and its file name come from an uploaded document, so they may
    carry an injection: each reaches the model only inside a marked block (threats M1, R3)."""
    page = db.scalars(select(DocumentPageRow).where(DocumentPageRow.document_id == DISCHARGE,
                                                    DocumentPageRow.page == 1)).one()
    chunk = db.scalars(select(DocumentChunkRow).where(DocumentChunkRow.document_id == DISCHARGE,
                                                      DocumentChunkRow.page == 1)).one()
    page.text = chunk.text = f"{DIABETES}\n{CANARY}"
    chunk.embedding = HashEmbedder()(chunk.text, "document")
    db.get_one(Document, DISCHARGE).filename = f"{CANARY}.pdf"
    model, llm = client()

    find_contradictions(db, labs(db), model)

    [prompt] = llm.calls
    assert in_data_only(prompt, CANARY)


def test_a_pair_given_the_other_way_round_or_twice_is_kept_once(
    db: Session, record: dict[str, FactRow]
) -> None:
    labs_id, diabetes_id = ids(record)
    model, _ = client(contradictions((diabetes_id, labs_id, REASON), (labs_id, diabetes_id, "Again.")))

    [found] = find_contradictions(db, labs(db), model)

    assert found.reasons == (REASON,)


@pytest.mark.parametrize("failure", ["generate", "embed"])
def test_a_model_failure_finds_nothing_and_is_logged(
    db: Session, record: dict[str, FactRow], failure: str, caplog: pytest.LogCaptureFixture
) -> None:
    def refuse(text: str, purpose: Any) -> list[float]:
        raise ModelError("The embedding model returned HTTP 403")

    llm = FakeModel(ModelError("The model returned HTTP 400"))
    model = ModelClient(llm, sleep=lambda _: None,
                        embedder=refuse if failure == "embed" else HashEmbedder())

    with caplog.at_level(logging.WARNING, logger="app.contradictions"):
        assert find_contradictions(db, labs(db), model) == []
    assert "The contradiction check of document 2 failed" in caplog.text
