import pytest
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.chunks import MAX_WORDS, DocumentChunkRow, split_page
from app.facts import TextSource
from app.model_client import EMBEDDING_DIMENSIONS
from app.tables import Document, DocumentPageRow, Patient
from app.users import Role, User


def words(text: str) -> list[str]:
    return text.split()


def lines(count: int, words_per_line: int, word: str = "word") -> str:
    return "\n".join(" ".join([f"{word}{n}"] * words_per_line) for n in range(count))


# --- split_page ------------------------------------------------------------


def test_a_short_page_is_one_chunk_without_its_outer_blank_lines() -> None:
    page = "\n\nDischarge summary\nMetformin 500 mg twice daily\n\n"

    assert split_page(page) == ["Discharge summary\nMetformin 500 mg twice daily"]


@pytest.mark.parametrize("page", ["", "   ", "\n\n\t\n"])
def test_a_page_with_no_text_has_no_chunks(page: str) -> None:
    # A scan saved as a PDF has no text layer; there is nothing to search.
    assert split_page(page) == []


def test_a_long_page_breaks_at_line_ends_and_keeps_every_word_in_order() -> None:
    page = lines(count=12, words_per_line=40)  # 480 words

    chunks = split_page(page)

    assert len(chunks) == 2
    assert all(len(words(c)) <= MAX_WORDS for c in chunks)
    assert [w for c in chunks for w in words(c)] == words(page)
    # No line is cut in two: every chunk is whole lines of the page.
    page_lines = page.splitlines()
    assert all(line in page_lines for c in chunks for line in c.splitlines())


def test_a_paragraph_end_is_preferred_to_a_line_end() -> None:
    first = lines(count=4, words_per_line=40, word="first")  # 160 words
    second = lines(count=4, words_per_line=40, word="second")  # 160 words

    assert split_page(f"{first}\n\n{second}") == [first, second]


def test_a_line_longer_than_a_chunk_is_split_between_words() -> None:
    page = " ".join(f"w{n}" for n in range(MAX_WORDS * 2 + 10))

    chunks = split_page(page)

    assert [len(words(c)) for c in chunks] == [MAX_WORDS, MAX_WORDS, 10]
    assert " ".join(chunks) == page


# --- the document_chunks table -----------------------------------------------


@pytest.fixture
def session(db: Session) -> Session:
    """Patients 1 and 2, and document 1 of patient 1 with its page 1."""
    db.add_all(
        [
            User(id=1, email="n@clinic.example", full_name="N", role=Role.nurse,
                 password_hash="x"),
            Patient(id=1, mrn="SYN-00001", full_name="William Waters"),
            Patient(id=2, mrn="SYN-00002", full_name="Ada Lane"),
        ]
    )
    db.flush()
    db.add(Document(id=1, patient_id=1, filename="rx.pdf", mime_type="application/pdf",
                    storage_path="1/rx.pdf", uploaded_by=1))
    db.flush()
    db.add(DocumentPageRow(document_id=1, page=1, text="Metformin", source=TextSource.pdf_text))
    db.commit()
    return db


def chunk(**fields: object) -> DocumentChunkRow:
    values: dict[str, object] = {
        "patient_id": 1, "document_id": 1, "page": 1, "position": 0, "text": "Metformin",
        "embedding": [0.5] * EMBEDDING_DIMENSIONS,
    }
    return DocumentChunkRow(**{**values, **fields})


def test_a_chunk_cannot_name_a_patient_other_than_its_documents(session: Session) -> None:
    # A search filters chunks by patient_id, so a wrong one would show this text to
    # another patient's staff. The database refuses it.
    session.add(chunk(patient_id=2))

    with pytest.raises(IntegrityError):
        session.commit()


def test_a_chunk_must_point_to_a_stored_page(session: Session) -> None:
    session.add(chunk(page=2))

    with pytest.raises(IntegrityError):
        session.commit()


def test_deleting_a_documents_pages_deletes_their_chunks(session: Session) -> None:
    # A new reading replaces the pages, and the old chunks go with them.
    session.add(chunk())
    session.commit()

    session.execute(delete(DocumentPageRow).where(DocumentPageRow.document_id == 1))
    session.commit()

    assert session.scalars(select(DocumentChunkRow)).all() == []
