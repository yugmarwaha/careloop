import io
import json
import shutil
from pathlib import Path
from typing import Any

import pytest
from pypdf import PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.worker
from app.config import REPO_ROOT, get_settings
from app.facts import ExtractedFact, FactStatus
from app.model_client import (
    EmbeddingPurpose,
    FakeBackend,
    HashEmbedder,
    ModelClient,
)
from app.reading import (
    SCAN_TASK,
    TASK,
    DocumentUnreadable,
    is_no_allergy_statement,
    pdf_pages,
    read_document,
)
from app.tables import (
    Document,
    DocumentStatus,
    ExtractionRunRow,
    FactRow,
    Patient,
)
from app.users import Role, User
from app.validation import build_prompt
from app.worker import run_reading
from tests.model_responses import labelled, perfect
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


class EmbedRecorder:
    """The offline embedder, recording what each text was embedded for."""

    def __init__(self) -> None:
        self.purposes: list[EmbeddingPurpose] = []
        self.texts: list[str] = []

    def __call__(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        self.purposes.append(purpose)
        self.texts.append(text)
        return HashEmbedder()(text, purpose)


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


@pytest.fixture
def worker_db(record: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setattr(app.worker, "get_engine", lambda: record.get_bind())
    return record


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


def test_a_no_allergy_statement_is_never_stored_as_an_allergy() -> None:
    for name in ["No known allergies", "NKDA", "No known drug allergies.", "none"]:
        fact = ExtractedFact(quote=f"Allergies: {name}", page=1, confidence=1.0, kind="allergy", name=name)

        assert is_no_allergy_statement(fact)


def test_a_real_allergy_or_another_kind_is_kept() -> None:
    for kind, name in [("allergy", "penicillin"), ("allergy", "nuts"),
        ("diagnosis", "None known")]:
        fact = ExtractedFact(quote=name, page=1, confidence=1.0, kind=kind, name=name)

        assert not is_no_allergy_statement(fact)
