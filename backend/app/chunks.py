"""Document chunks for retrieval: each page's text cut into passages and embedded.

`add_chunks(session, document, pages, client)` is the read step's last part
(`app.reading`): it cuts each page into chunks, embeds them through the model client
as documents, and adds the rows without committing, like the rest of that step. If
embedding fails, the worker's rollback drops this reading's facts and pages too, and
the document ends Failed.

`split_page(text)` cuts one page into chunks of at most `MAX_WORDS` words. It breaks
at a paragraph end where it can, then at a line end, and splits between words only a
line longer than a whole chunk. A chunk never spans two pages, so every search result
points to one page of one document.

`document_chunks` holds each chunk with its embedding. Each row carries `patient_id`,
and the database guarantees it is the patient of the chunk's document, so a search can
filter by patient inside its SQL (`ST4CP9`) and still never reach another patient's
text. The rows hang off `document_pages`: when a new reading replaces a document's
pages, its old chunks are deleted with them.
"""

import re
from collections.abc import Sequence

from pgvector.sqlalchemy import VECTOR
from sqlalchemy import ForeignKey, ForeignKeyConstraint, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.database import Base
from app.facts import PageText
from app.model_client import EMBEDDING_DIMENSIONS, ModelClient
from app.tables import Document

# A few hundred words: long enough to hold a medication list or a lab panel with its
# context, short enough that one chunk is about one thing (decision sbhargava24/009).
MAX_WORDS = 250

# Where a page may break, from the best place to the last resort, and how the pieces
# rejoin.
_BREAKS = (re.compile(r"\n\s*\n"), re.compile(r"\n"), re.compile(r"\s+"))
_JOINERS = ("\n\n", "\n", " ")


class DocumentChunkRow(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        # Access control filters chunks by patient_id, so it must be the document's.
        ForeignKeyConstraint(
            ["document_id", "patient_id"], ["documents.id", "documents.patient_id"]
        ),
        ForeignKeyConstraint(
            ["document_id", "page"],
            ["document_pages.document_id", "document_pages.page"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("document_id", "page", "position"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    document_id: Mapped[int] = mapped_column(Integer)
    page: Mapped[int] = mapped_column(Integer)
    position: Mapped[int] = mapped_column(Integer)  # 0 for the page's first chunk
    text: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list[float]] = mapped_column(VECTOR(EMBEDDING_DIMENSIONS))


def add_chunks(
    session: Session, document: Document, pages: Sequence[PageText], client: ModelClient
) -> int:
    """Adds the chunks of `pages`, the document's stored pages, with their embeddings,
    and returns how many. Never commits. Raises `ModelError` if embedding fails."""
    session.flush()  # The pages first: each chunk points at one.
    placed = [
        (page.page, position, text)
        for page in pages
        for position, text in enumerate(split_page(page.text))
    ]
    vectors = client.embed([text for _, _, text in placed], purpose="document")
    session.add_all(
        DocumentChunkRow(
            patient_id=document.patient_id,
            document_id=document.id,
            page=page,
            position=position,
            text=text,
            embedding=vector,
        )
        for (page, position, text), vector in zip(placed, vectors, strict=True)
    )
    return len(placed)


def split_page(text: str, max_words: int = MAX_WORDS) -> list[str]:
    """The page's chunks in order, each at most `max_words` words, with every word of
    the page in exactly one chunk. A page with no words has none."""
    return _split(text.strip(), max_words, level=0)


def _split(text: str, max_words: int, level: int) -> list[str]:
    if not text:
        return []
    if _count(text) <= max_words:
        return [text]
    chunks: list[str] = []
    current: list[str] = []
    current_words = 0
    for piece in _BREAKS[level].split(text):
        # A piece too long for one chunk is split at the next kind of break.
        for part in _split(piece.strip(), max_words, level + 1):
            part_words = _count(part)
            if current and current_words + part_words > max_words:
                chunks.append(_JOINERS[level].join(current))
                current, current_words = [], 0
            current.append(part)
            current_words += part_words
    if current:
        chunks.append(_JOINERS[level].join(current))
    return chunks


def _count(text: str) -> int:
    return len(text.split())
