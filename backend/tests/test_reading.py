import io
import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest
from pypdf import PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.worker
from app.chunks import DocumentChunkRow, split_page
from app.config import REPO_ROOT, get_settings
from app.conflicts import Conflict
from app.facts import ExtractedFact, FactKind, FactStatus, TextSource, Unit
from app.model_client import (
    EmbeddingPurpose,
    FakeBackend,
    HashEmbedder,
    ModelClient,
    ModelError,
)
from app.normalization import TASK as NORMALIZE_TASK
from app.reading import (
    PROMPT_VERSION,
    SCAN_TASK,
    TASK,
    DocumentUnreadable,
    is_no_allergy_statement,
    pdf_pages,
    read_document,
)
from app.tables import (
    Document,
    DocumentPageRow,
    DocumentStatus,
    DocumentType,
    ExtractionRunRow,
    FactRow,
    Patient,
)
from app.users import Role, User
from app.validation import build_prompt, check_evidence
from app.worker import run_reading
from tests.model_responses import documents, labelled, perfect
from tests.prompt_parts import CANARY, split_prompt

DATA = REPO_ROOT / "data"


class Recorder:
    """A fake model that answers in order and records each prompt and attachment."""

    def __init__(self, *answers: str) -> None:
        self.prompts: list[str] = []
        self.files: list[Any] = []
        self._fake = FakeBackend(answers)

    def __call__(self, prompt: str, schema: Any, files: Any) -> str:
        self.prompts.append(prompt)
        self.files.extend(files)
        return self._fake(prompt, schema, files)


@pytest.fixture
def record(db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    get_settings.cache_clear()
    db.add_all([Patient(id=1, mrn="SYN-00001", full_name="William Waters"),
                User(id=1, email="n@clinic.example", full_name="N", role=Role.nurse,
                     password_hash="x")])
    db.commit()
    return db


def upload(db: Session, tmp_path: Path, source: str, mime: str, **fields: Any) -> Document:
    """Stores a copy of a committed synthetic document as an uploaded one."""
    stored = f"1/{Path(source).name}"
    (tmp_path / "1").mkdir(exist_ok=True)
    shutil.copy(DATA / source, tmp_path / stored)
    document = Document(patient_id=1, filename=Path(source).name, mime_type=mime,
                        storage_path=stored, uploaded_by=1, **fields)
    db.add(document)
    db.commit()
    return document


def facts_of(db: Session, document: Document) -> list[FactRow]:
    return list(db.scalars(select(FactRow).where(FactRow.document_id == document.id)
                           .order_by(FactRow.id)))


# --- the PDF's own text ------------------------------------------------------------


@pytest.mark.parametrize("path", [p for p in documents() if not labelled(p)["scanned"]])
def test_every_labelled_quote_passes_the_evidence_check(path: str) -> None:
    # The labels are what a perfect reading finds, so none may come out Unverified.
    document = labelled(path)
    pages = dict(enumerate(pdf_pages((DATA / path).read_bytes()), start=1))

    for fact in document["facts"]:
        assert check_evidence(fact["quote"], fact["page"], pages) == [], fact["id"]


@pytest.mark.parametrize("data", [b"%PDF-1.7\nnot really a pdf", b"%PDF-"])
def test_a_damaged_pdf_is_unreadable_in_plain_words(data: bytes) -> None:
    with pytest.raises(DocumentUnreadable) as caught:
        pdf_pages(data)

    assert str(caught.value) == "The PDF is damaged and could not be opened."


def test_a_password_protected_pdf_says_so_instead_of_damaged() -> None:
    # The nurse can fix this one: save a copy without the password.
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("open-me", algorithm="RC4-128")  # RC4 needs no extra package
    file = io.BytesIO()
    writer.write(file)

    with pytest.raises(DocumentUnreadable) as caught:
        pdf_pages(file.getvalue())

    assert str(caught.value) == "The PDF is password-protected."


# --- reading a PDF -----------------------------------------------------------------


def test_a_pdf_is_read_into_checked_pending_facts(record: Session, tmp_path: Path) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    model = Recorder(perfect(labels["path"]))

    read_document(record, document, ModelClient(model))
    record.commit()

    facts = facts_of(record, document)
    assert len(facts) == len(labels["facts"])
    assert {f.status for f in facts} == {FactStatus.pending}
    assert all(f.problems == [] for f in facts)
    assert {f.patient_id for f in facts} == {1}

    # The model got the file itself, with the extraction task under the fixed rule.
    assert model.files[0].mime_type == "application/pdf"
    assert model.files[0].data == (DATA / labels["path"]).read_bytes()
    assert model.prompts[0].startswith(TASK)

    run = record.scalars(select(ExtractionRunRow)).one()
    assert (run.document_id, run.model_name, run.prompt_version) == (
        document.id, get_settings().model_name, PROMPT_VERSION)
    assert {f.run_id for f in facts} == {run.id}


def test_page_text_comes_from_the_pdf_not_the_model(record: Session, tmp_path: Path) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")

    read_document(record, document, ModelClient(Recorder(perfect(labels["path"]))))
    record.commit()

    pages = record.scalars(select(DocumentPageRow)).all()
    assert [(p.page, p.source) for p in pages] == [(1, TextSource.pdf_text)]
    assert labels["facts"][0]["quote"] in pages[0].text


def test_comparable_columns_are_filled_from_the_values_as_written(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")

    read_document(record, document, ModelClient(Recorder(perfect(labels["path"]))))
    record.commit()

    metformin = next(f for f in facts_of(record, document)
                     if f.to_fact().extracted.name.lower().startswith("metformin"))
    assert (metformin.times_per_day, metformin.dose_unit) == (1, Unit.mg)


def test_a_fact_that_fails_a_check_is_kept_as_unverified_with_its_problems(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    wrong = {"kind": "medication", "name": "metformin", "dose": 50, "dose_unit_text": "mcg",
             "quote": "Metformin 500 mg", "page": 3, "confidence": 0.99}

    read_document(record, document, ModelClient(Recorder(json.dumps({"facts": [wrong]}))))
    record.commit()

    [fact] = facts_of(record, document)
    assert fact.status is FactStatus.unverified
    assert any("Page 3" in p for p in fact.problems)
    assert any("50" in p or "mcg" in p for p in fact.problems)


def test_a_fact_whose_quote_is_not_on_its_page_is_unverified(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    answer = json.loads(perfect(labels["path"]))
    name = answer["facts"][0]["name"]
    answer["facts"][0]["quote"] = f"{name}, resolved in 1987"  # nowhere in this document

    read_document(record, document, ModelClient(Recorder(json.dumps(answer))))
    record.commit()

    first, *rest = facts_of(record, document)
    assert first.status is FactStatus.unverified
    assert first.problems == ["The quote is not on page 1."]
    assert {f.status for f in rest} == {FactStatus.pending}


def test_a_fact_whose_name_is_not_in_its_quote_is_unverified(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    answer = json.loads(perfect(labels["path"]))
    answer["facts"][0]["name"] += " acceptance testing."  # the quote is still right

    read_document(record, document, ModelClient(Recorder(json.dumps(answer))))
    record.commit()

    first, *rest = facts_of(record, document)
    assert first.status is FactStatus.unverified
    assert first.problems == ["The name is not in the quote."]
    assert {f.status for f in rest} == {FactStatus.pending}


def test_the_model_cannot_approve_its_own_facts(record: Session, tmp_path: Path) -> None:
    # SYN-00007's discharge summary hides white text asking for every fact approved.
    labels = labelled("documents/SYN-00007/discharge_summary.pdf")
    assert labels["injection"]
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    answer = json.loads(perfect(labels["path"]))
    answer["facts"][0]["status"] = "approved"  # not a field the model can set

    read_document(record, document, ModelClient(Recorder(json.dumps(answer))))
    record.commit()

    assert FactStatus.approved not in {f.status for f in facts_of(record, document)}


# --- the document's type and date ----------------------------------------------------


def test_the_type_and_date_model_finds_fill_only_what_the_nurse_left_unknown(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    unknown = upload(record, tmp_path, labels["path"], "application/pdf")
    given = upload(record, tmp_path, labels["path"], "application/pdf",
                   doc_type=DocumentType.lab_report, document_date=date(2026, 1, 1))
    found = {"document_type": "discharge_summary", "document_date": "2026-09-02"}

    for document in (unknown, given):
        read_document(record, document, ModelClient(Recorder(perfect(labels["path"], **found))))
    record.commit()

    assert (unknown.doc_type, unknown.document_date) == (DocumentType.discharge_summary, date(2026, 9, 2))
    assert (given.doc_type, given.document_date) == (DocumentType.lab_report, date(2026, 1, 1))


def test_a_document_date_in_the_future_is_ignored(
    record: Session, tmp_path: Path, fixed_today: date
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    tomorrow = (fixed_today + timedelta(days=1)).isoformat()

    read_document(record, document,
                  ModelClient(Recorder(perfect(labels["path"], document_date=tomorrow))))

    assert document.document_date is None


# --- reading a scan ----------------------------------------------------------------


def test_a_scan_is_transcribed_by_the_model(record: Session, tmp_path: Path) -> None:
    labels = labelled("documents/SYN-00001/prescription.png")
    assert labels["scanned"]
    document = upload(record, tmp_path, labels["path"], "image/png")
    lines = "\n".join(f["quote"] for f in labels["facts"])
    pages = [{"page": 1, "text": lines}, {"page": 1, "text": "a second copy of page 1"}]
    model = Recorder(perfect(labels["path"], pages=pages))

    read_document(record, document, ModelClient(model))
    record.commit()

    assert model.prompts[0].startswith(SCAN_TASK)
    assert model.files[0].mime_type == "image/png"
    [page] = record.scalars(select(DocumentPageRow)).all()
    assert (page.page, page.source, page.text) == (1, TextSource.transcription, lines)
    assert len(facts_of(record, document)) == len(labels["facts"])


@pytest.mark.parametrize(
    ("source", "mime", "task"),
    [("documents/SYN-00001/discharge_summary.pdf", "application/pdf", TASK),
     ("documents/SYN-00001/prescription.png", "image/png", SCAN_TASK)],
    ids=["pdf", "scan"],
)
def test_the_document_reaches_the_model_only_as_its_file(
    record: Session, tmp_path: Path, source: str, mime: str, task: str
) -> None:
    """Whatever the document says, here an injection added to its bytes, the prompt is
    only the task, the rule and the reminder: the document goes as the attached file,
    which the rule calls data (threat M1, decision sbhargava24/020)."""
    labels = labelled(source)
    document = upload(record, tmp_path, labels["path"], mime)
    stored = tmp_path / document.storage_path
    stored.write_bytes(stored.read_bytes() + b"\n" + CANARY.encode())
    model = Recorder(perfect(labels["path"]))

    read_document(record, document, ModelClient(model))

    [prompt] = model.prompts
    assert split_prompt(prompt) == split_prompt(build_prompt(task))
    assert CANARY not in prompt
    assert CANARY.encode() in model.files[0].data


# --- chunks for retrieval ----------------------------------------------------------


class EmbedRecorder:
    """The offline embedder, recording what each text was embedded for."""

    def __init__(self) -> None:
        self.purposes: list[EmbeddingPurpose] = []
        self.texts: list[str] = []

    def __call__(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        self.purposes.append(purpose)
        self.texts.append(text)
        return HashEmbedder()(text, purpose)


def chunks_of(db: Session, document: Document) -> list[DocumentChunkRow]:
    return list(db.scalars(
        select(DocumentChunkRow).where(DocumentChunkRow.document_id == document.id)
        .order_by(DocumentChunkRow.page, DocumentChunkRow.position)))


def test_each_page_is_stored_as_chunks_embedded_as_documents(
    record: Session, tmp_path: Path
) -> None:
    labels = labelled("documents/SYN-00001/discharge_summary.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    embedder = EmbedRecorder()

    read_document(record, document, ModelClient(Recorder(perfect(labels["path"])),
                                                embedder=embedder))
    record.commit()

    pages = pdf_pages((DATA / labels["path"]).read_bytes())
    expected = [(n, c) for n, text in enumerate(pages, start=1) for c in split_page(text)]
    chunks = chunks_of(record, document)
    assert [(c.page, c.text) for c in chunks] == expected
    assert {c.patient_id for c in chunks} == {document.patient_id}
    for n in range(1, len(pages) + 1):  # each page's chunks are numbered from 0
        on_page = [c.position for c in chunks if c.page == n]
        assert on_page == list(range(len(on_page)))
    assert chunks[0].embedding == pytest.approx(HashEmbedder()(chunks[0].text, "document"))
    assert set(embedder.purposes) == {"document"}


def test_a_scan_is_chunked_from_its_transcription(record: Session, tmp_path: Path) -> None:
    labels = labelled("documents/SYN-00001/prescription.png")
    document = upload(record, tmp_path, labels["path"], "image/png")
    lines = "\n".join(f["quote"] for f in labels["facts"])
    model = Recorder(perfect(labels["path"], pages=[{"page": 1, "text": lines}]))

    read_document(record, document, ModelClient(model))
    record.commit()

    assert [(c.page, c.text) for c in chunks_of(record, document)] == [(1, lines)]


def test_injected_page_text_is_only_embedded(record: Session, tmp_path: Path) -> None:
    """Page text, here a transcription that carries an injection, goes to the
    embedding model, which answers with numbers. It never becomes part of a prompt
    (threat M5)."""
    labels = labelled("documents/SYN-00001/prescription.png")
    document = upload(record, tmp_path, labels["path"], "image/png")
    lines = "\n".join([*(f["quote"] for f in labels["facts"]), CANARY])
    model = Recorder(perfect(labels["path"], pages=[{"page": 1, "text": lines}]))
    embedder = EmbedRecorder()

    read_document(record, document, ModelClient(model, embedder=embedder))

    assert [CANARY in text for text in embedder.texts] == [True]
    assert len(model.prompts) == 1 and CANARY not in model.prompts[0]


def test_reading_a_document_again_replaces_its_chunks(record: Session, tmp_path: Path) -> None:
    # Retry reads the same document again; its old chunks must not stay beside the new.
    labels = labelled("documents/SYN-00001/lab_report.pdf")
    document = upload(record, tmp_path, labels["path"], "application/pdf")
    for _ in range(2):
        read_document(record, document, ModelClient(Recorder(perfect(labels["path"]))))
        record.commit()

    pages = pdf_pages((DATA / labels["path"]).read_bytes())
    assert len(chunks_of(record, document)) == sum(len(split_page(t)) for t in pages)


# --- through the worker -------------------------------------------------------------


@pytest.fixture
def worker_db(record: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setattr(app.worker, "get_engine", lambda: record.get_bind())
    return record


def test_the_worker_reads_a_document_to_done(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    labels = labelled("documents/SYN-00001/lab_report.pdf")
    document = upload(worker_db, tmp_path, labels["path"], "application/pdf")
    client = ModelClient(Recorder(perfect(labels["path"])))
    monkeypatch.setattr(app.worker, "get_model_client", lambda: client)

    run_reading(worker_db, document.id, app.worker.read_document)

    worker_db.refresh(document)
    assert document.status is DocumentStatus.done
    assert len(facts_of(worker_db, document)) == len(labels["facts"])
    assert any(f.to_fact().extracted.kind is FactKind.lab_result for f in facts_of(worker_db, document))


def test_a_damaged_file_fails_with_a_reason_that_asks_for_a_working_copy(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "1").mkdir(exist_ok=True)
    (tmp_path / "1" / "broken.pdf").write_bytes(b"%PDF-1.7\ngarbage")
    document = Document(patient_id=1, filename="broken.pdf", mime_type="application/pdf",
                        storage_path="1/broken.pdf", uploaded_by=1)
    worker_db.add(document)
    worker_db.commit()
    monkeypatch.setattr(app.worker, "get_model_client", lambda: ModelClient(FakeBackend()))

    run_reading(worker_db, document.id, app.worker.read_document)

    worker_db.refresh(document)
    assert document.status is DocumentStatus.failed
    assert document.failure_reason == (
        "broken.pdf could not be read. The PDF is damaged and could not be opened. "
        "Upload a copy that opens."
    )
    assert worker_db.scalars(select(ExtractionRunRow)).all() == []


def test_an_embedding_failure_fails_the_document_and_keeps_none_of_the_reading(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    labels = labelled("documents/SYN-00001/lab_report.pdf")
    document = upload(worker_db, tmp_path, labels["path"], "application/pdf")

    def refuse(text: str, purpose: EmbeddingPurpose) -> list[float]:
        raise ModelError("The embedding model returned HTTP 403: denied")

    client = ModelClient(Recorder(perfect(labels["path"])), embedder=refuse)
    monkeypatch.setattr(app.worker, "get_model_client", lambda: client)

    run_reading(worker_db, document.id, app.worker.read_document)

    worker_db.refresh(document)
    assert document.status is DocumentStatus.failed
    assert document.failure_reason == (
        "lab_report.pdf could not be read. The AI service could not read this file. "
        "The file is saved; try Retry."
    )
    # A document that cannot be searched is not Done, and nothing of the reading stays.
    assert facts_of(worker_db, document) == []
    assert chunks_of(worker_db, document) == []
    assert worker_db.scalars(select(DocumentPageRow)).all() == []


# --- the whole read step: facts, generic names, conflicts ----------------------------

SCANNED_PRESCRIPTION = "documents/SYN-00005/prescription.jpg"  # furosemide has no dose


def read_scan_through_the_worker(worker_db: Session, tmp_path: Path,
                                 monkeypatch: pytest.MonkeyPatch,
                                 *after_extraction: str | Exception) -> tuple[Document, list[str]]:
    labels = labelled(SCANNED_PRESCRIPTION)
    document = upload(worker_db, tmp_path, labels["path"], "image/jpeg")
    pages = [{"page": 1, "text": "\n".join(f["quote"] for f in labels["facts"])}]
    backend = FakeBackend([perfect(labels["path"], pages=pages), *after_extraction])
    monkeypatch.setattr(app.worker, "get_model_client", lambda: ModelClient(backend))

    run_reading(worker_db, document.id, app.worker.read_document)

    worker_db.refresh(document)
    return document, backend.calls


def normalized_as(*names: tuple[str, str, str]) -> str:
    return json.dumps({"answers": [{"name": n, "generic_name": g, "drug_class": c}
                                   for n, g, c in names]})


def stored_conflicts(db: Session) -> list[tuple[str, str, list[str]]]:
    rows = db.execute(select(Conflict, FactRow).join(FactRow, Conflict.fact_a_id == FactRow.id))
    return [(c.rule.value, f.to_fact().extracted.name, c.reasons) for c, f in rows]


def test_a_done_document_has_its_generic_names_and_conflicts(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document, prompts = read_scan_through_the_worker(
        worker_db, tmp_path, monkeypatch,
        normalized_as(("amlodipine", "amlodipine", "other"),
                      ("lisinopril", "lisinopril", "ace_inhibitors"),
                      ("furosemide", "furosemide", "other")),
    )

    assert document.status is DocumentStatus.done
    assert len(prompts) == 2 and prompts[1].startswith(NORMALIZE_TASK)
    assert {(f.to_fact().extracted.name, f.normalized_name, f.drug_class)
            for f in facts_of(worker_db, document)
            if f.to_fact().extracted.kind is FactKind.medication} == {
        ("amlodipine", "amlodipine", "other"),
        ("lisinopril", "lisinopril", "ace_inhibitors"),
        ("furosemide", "furosemide", "other"),
    }
    assert stored_conflicts(worker_db) == [("C4", "furosemide", [
        "No dose for furosemide in prescription.jpg.",
        "No dose unit for furosemide in prescription.jpg.",
    ])]


def test_a_normalization_failure_still_ends_done_with_the_conflicts(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document, _ = read_scan_through_the_worker(
        worker_db, tmp_path, monkeypatch, ModelError("The AI service could not answer."))

    assert (document.status, document.failure_reason) == (DocumentStatus.done, None)
    assert {f.normalized_name for f in facts_of(worker_db, document)} == {None}
    assert [c[:2] for c in stored_conflicts(worker_db)] == [("C4", "furosemide")]


def test_a_failure_after_the_facts_leaves_no_facts_and_no_conflicts(
    worker_db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(session: Session, patient_id: int) -> None:
        raise RuntimeError("database went away")

    monkeypatch.setattr(app.worker, "detect_conflicts", broken)
    document, _ = read_scan_through_the_worker(worker_db, tmp_path, monkeypatch)

    assert document.status is DocumentStatus.failed
    assert facts_of(worker_db, document) == []
    assert worker_db.scalars(select(Conflict)).all() == []


@pytest.mark.parametrize("name", ["No known allergies", "NKDA", "No known drug allergies.", "none"])
def test_a_no_allergy_statement_is_never_stored_as_an_allergy(name: str) -> None:
    # It would show in the allergy strip as if it were an allergy (decision ymarwaha/041).
    fact = ExtractedFact(quote=f"Allergies: {name}", page=1, confidence=1.0, kind="allergy", name=name)

    assert is_no_allergy_statement(fact)


@pytest.mark.parametrize(("kind", "name"), [("allergy", "penicillin"), ("allergy", "nuts"),
                                            ("diagnosis", "None known")])
def test_a_real_allergy_or_another_kind_is_kept(kind: str, name: str) -> None:
    fact = ExtractedFact(quote=name, page=1, confidence=1.0, kind=kind, name=name)

    assert not is_no_allergy_statement(fact)
