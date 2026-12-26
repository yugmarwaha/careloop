"""Reading one document: the model extracts its facts, and code checks them before they are stored.

`read_document` is the worker's read step (`app.worker.run_reading`). It adds rows to
the session and never commits, so a failure anywhere leaves nothing behind:

1. **A run.** One `extraction_runs` row with the model and `PROMPT_VERSION`, so the
   evaluation can compare readings.
2. **The page text.** For a PDF, code reads each page's text layer with pypdf
   (`TextSource.pdf_text`): the evidence check then compares the model's quotes with text
   the model did not write. An image has no text layer, so the model transcribes it as part
   of its answer (`ScannedExtraction`, `TextSource.transcription`).
3. **The facts.** The model gets the file as an attachment under `validation.build_prompt`'s
   fixed rule, so text inside it is data, never instructions. Each fact then passes
   `validation.check_fact` and the evidence check (`validation.check_evidence`: is
   its quote on its page?). One with any problem is stored as Unverified with the
   problems in plain words, never dropped, so the clinician still sees it. Code fills
   the comparable columns (`facts.derived_columns`). Every fact starts Pending or
   Unverified; nothing the model says can approve one.
4. **The document's type and date**, if the nurse left them unknown at upload.
5. **The chunks for retrieval**: each page cut into passages and embedded
   (`chunks.add_chunks`). A document whose chunks cannot be embedded fails. A PDF
   with no text layer (a scan saved as a PDF) has no page text, so it ends Done with
   facts but no chunks, and a search cannot find it.

Change `TASK` or the schema and bump `PROMPT_VERSION` with it.
"""

import io
import logging
import re
from datetime import date
from typing import Literal

from pydantic import BaseModel
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.chunks import add_chunks
from app.config import get_settings
from app.facts import (
    ExtractedFact,
    Extraction,
    Fact,
    FactKind,
    FactStatus,
    PageText,
    ScannedExtraction,
    TextSource,
    derived_columns,
)
from app.model_client import Attachment, ModelClient
from app.tables import (
    Document,
    DocumentPageRow,
    DocumentType,
    ExtractionRunRow,
    FactRow,
)
from app.uploads import path_of
from app.validation import check_evidence, check_fact, check_name

log = logging.getLogger(__name__)

PROMPT_VERSION = "extract-v6"

TASK = (
    "Read the attached clinical document and list every medication, allergy, diagnosis "
    "and lab result it states. For each one, give the values exactly as the document "
    "writes them (for example the frequency \"BID\", or the unit \"mg/dL\"), the exact "
    "line it comes from as `quote`, copied character for character, the page number, "
    "and your confidence from 0 to 1. A medication the document says was stopped has "
    "`active` false, and one it lists as current has `active` true. A numeric result "
    "goes in `value` only; `value_text` is for a result with no number, such as "
    "\"positive\". A lab result is a test the document reports a result for; a "
    "reason given in passing, such as \"stopped: high potassium\", is not one. Leave "
    "a field empty when the document does not state it; never "
    "guess a dose, unit, date or value. A statement that there are no allergies, such "
    "as \"No known allergies\" or \"NKDA\", is not an allergy: never list it as one. "
    "Also give the document's type (prescription, "
    "lab report or discharge summary) and its date, if it states one. On a lab report "
    "the collection date (\"Collected:\") is both the document's date and the "
    "`fact_date` of every result on it."
)
SCAN_TASK = (
    TASK + " The document is a scanned image with no text layer, so also transcribe "
    "each page's text, line by line, in `pages`."
)


class DocumentFacts(Extraction):
    """The model's answer for a PDF: its facts, and what kind of document it is."""

    document_type: Literal["prescription", "lab_report", "discharge_summary"] | None = None
    document_date: date | None = None


class ScannedDocumentFacts(ScannedExtraction, DocumentFacts):
    """The model's answer for an image: the same, plus its transcription of each page."""


class DocumentUnreadable(Exception):
    """The file itself cannot be read, such as a damaged or password-protected PDF.
    `str(error)` is the reason in plain words."""


def pdf_pages(data: bytes) -> list[str]:
    """Each page's text, from the PDF's own text layer. A page with no text (a scan
    saved as a PDF) gives ""."""
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise DocumentUnreadable("The PDF is password-protected.")
        return [page.extract_text() or "" for page in reader.pages]
    except (PdfReadError, ValueError, KeyError) as error:
        raise DocumentUnreadable("The PDF is damaged and could not be opened.") from error


def read_document(session: Session, document: Document, client: ModelClient) -> None:
    """Extracts, checks and stores the facts of `document`. Adds rows; never commits."""
    data = path_of(document.storage_path).read_bytes()
    attachment = Attachment(data=data, mime_type=document.mime_type)

    answer: DocumentFacts
    if document.mime_type == "application/pdf":
        texts = pdf_pages(data)
        answer = client.generate(TASK, DocumentFacts, files=[attachment])
        pages = [PageText(page=n, text=text) for n, text in enumerate(texts, start=1)]
        source = TextSource.pdf_text
    else:
        scanned = client.generate(SCAN_TASK, ScannedDocumentFacts, files=[attachment])
        answer = scanned
        pages = _one_text_per_page(scanned.pages)
        source = TextSource.transcription

    run = ExtractionRunRow(
        document_id=document.id,
        model_name=get_settings().model_name,
        prompt_version=PROMPT_VERSION,
    )
    session.add(run)
    session.flush()

    # A document has one set of pages: the latest reading's.
    session.execute(delete(DocumentPageRow).where(DocumentPageRow.document_id == document.id))
    session.add_all(
        DocumentPageRow(document_id=document.id, page=p.page, text=p.text, source=source)
        for p in pages
    )

    texts_by_page = {p.page: p.text for p in pages}
    today = date.today()
    for extracted in answer.facts:
        if is_no_allergy_statement(extracted):
            continue
        session.add(FactRow.from_fact(_checked(extracted, run.id, document, texts_by_page, today)))

    _fill_document_details(document, answer, today)
    # Replacing the pages above also deleted the last reading's chunks (ON DELETE CASCADE).
    chunk_count = add_chunks(session, document, pages, client)
    log.info(
        "Read document %s: %d facts, %d pages, %d chunks",
        document.id, len(answer.facts), len(pages), chunk_count,
    )


# What a document writes to say the patient has no allergies. The prompt says these are
# not allergies; this catches a model that lists one anyway, since an "allergy" named
# "No known allergies" would show in the allergy strip as if it were one. Only a
# clinician's record may say there are none, so the reading stores nothing for it.
_NO_ALLERGY = re.compile(
    r"^\s*(no\s+known\s+(drug\s+)?allergies|nkda|nka|none\s+known|no\s+allergies(\s+known)?|none)\s*\.?\s*$",
    re.IGNORECASE,
)


def is_no_allergy_statement(fact: ExtractedFact) -> bool:
    """Whether `fact` is an allergy whose name only says there are none."""
    return fact.kind == FactKind.allergy and bool(_NO_ALLERGY.match(fact.name))


def _checked(
    extracted: ExtractedFact, run_id: int, document: Document, pages: dict[int, str], today: date
) -> Fact:
    page_count = max(pages, default=1)
    problems = check_fact(extracted, page_count=page_count, today=today)
    problems += check_evidence(extracted.quote, extracted.page, pages)
    problems += check_name(extracted.name, extracted.quote)
    return Fact(
        run_id=run_id,
        document_id=document.id,
        patient_id=document.patient_id,
        status=FactStatus.unverified if problems else FactStatus.pending,
        problems=problems,
        extracted=extracted,
        **derived_columns(extracted),
    )


def _one_text_per_page(pages: list[PageText]) -> list[PageText]:
    """The model's transcription, one entry per page: a page it gave twice keeps its
    first text, so the `(document, page)` key holds."""
    seen: dict[int, PageText] = {}
    for page in pages:
        seen.setdefault(page.page, page)
    return sorted(seen.values(), key=lambda p: p.page)


def _fill_document_details(document: Document, answer: BaseModel, today: date) -> None:
    """Sets the type and date the model found, only where the nurse gave none. A date in
    the future is a misreading, so it is ignored."""
    found_type = getattr(answer, "document_type", None)
    if document.doc_type is DocumentType.unknown and found_type:
        document.doc_type = DocumentType(found_type)
    found_date = getattr(answer, "document_date", None)
    if document.document_date is None and found_date and found_date <= today:
        document.document_date = found_date
