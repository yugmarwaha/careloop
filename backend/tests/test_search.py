from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

import app.search
from app.auth import SESSION_COOKIE, start_session
from app.chunks import DocumentChunkRow
from app.facts import TextSource
from app.main import app as api
from app.model_client import (
    EmbeddingPurpose,
    FakeBackend,
    HashEmbedder,
    ModelClient,
    ModelError,
    TransientModelError,
)
from app.search import search, search_statement
from app.tables import Document, DocumentPageRow, Patient
from app.users import PatientAssignment, Role, User
from tests.prompt_parts import CANARY

NURSE, CLINICIAN, ADMIN, OTHER_NURSE = 1, 2, 3, 4

# (document id, patient, file name, {page: [chunk texts]})
DOCUMENTS = [
    (1, 1, "discharge_lakeview.pdf", {
        1: ["Allergies: penicillin (rash).", "Diagnoses: type 2 diabetes mellitus."],
        2: ["Discharge medications: metformin 500 mg by mouth twice daily."],
    }),
    (2, 1, "labs_1020.pdf", {1: ["HbA1c 8.1 % on 20 Oct 2026."]}),
    # Patient 2's text matches a penicillin search better than anything of patient 1.
    (3, 2, "other_patient.pdf", {1: ["Penicillin allergy: anaphylaxis to penicillin."]}),
]


class SpyEmbedder(HashEmbedder):
    """The offline embedder, remembering each text and purpose it was given."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, EmbeddingPurpose]] = []

    def __call__(self, text: str, purpose: EmbeddingPurpose) -> list[float]:
        self.calls.append((text, purpose))
        return super().__call__(text, purpose)


@pytest.fixture
def embedder() -> SpyEmbedder:
    return SpyEmbedder()


@pytest.fixture
def client(embedder: SpyEmbedder) -> ModelClient:
    # FakeBackend with no answers: a search never generates text.
    return ModelClient(FakeBackend(), embedder=embedder)


@pytest.fixture
def record(db: Session) -> Session:
    """Patients 1 and 2 with the chunks in `DOCUMENTS`, embedded by the offline fake as
    the reading would embed them. The nurse and clinician are assigned to patient 1,
    the other nurse to patient 2."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
        User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
             role=Role.nurse, password_hash="x"),
        User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
             role=Role.clinician, password_hash="x"),
        User(id=ADMIN, email="admin@clinic.example", full_name="Ada Admin",
             role=Role.admin, password_hash="x"),
        User(id=OTHER_NURSE, email="tlee@clinic.example", full_name="Tom Lee",
             role=Role.nurse, password_hash="x"),
    ])
    db.flush()
    db.add_all([
        PatientAssignment(user_id=NURSE, patient_id=1),
        PatientAssignment(user_id=CLINICIAN, patient_id=1),
        PatientAssignment(user_id=OTHER_NURSE, patient_id=2),
    ])
    embed = HashEmbedder()
    for doc_id, patient_id, name, pages in DOCUMENTS:
        db.add(Document(id=doc_id, patient_id=patient_id, filename=name,
                        mime_type="application/pdf", storage_path=f"{patient_id}/{doc_id}.pdf",
                        uploaded_by=NURSE))
        db.flush()
        for page, texts in pages.items():
            db.add(DocumentPageRow(document_id=doc_id, page=page, text="\n\n".join(texts),
                                   source=TextSource.pdf_text))
            db.flush()
            db.add_all(
                DocumentChunkRow(patient_id=patient_id, document_id=doc_id, page=page,
                                 position=position, text=text,
                                 embedding=embed(text, "document"))
                for position, text in enumerate(texts)
            )
    db.commit()
    return db


def test_the_closest_chunk_comes_first_with_its_document_and_page(
    record: Session, client: ModelClient
) -> None:
    results = search(record, 1, "metformin twice daily", client)

    assert (results[0].document_id, results[0].filename, results[0].page) == (
        1, "discharge_lakeview.pdf", 2,
    )
    assert results[0].text == "Discharge medications: metformin 500 mg by mouth twice daily."


def test_results_are_every_chunk_of_the_patient_closest_first(
    record: Session, client: ModelClient
) -> None:
    results = search(record, 1, "HbA1c", client)

    assert results[0].filename == "labs_1020.pdf"
    assert len(results) == 4  # all of patient 1's chunks, none of patient 2's


def test_another_patients_text_never_appears_even_when_it_matches_better(
    record: Session, client: ModelClient
) -> None:
    results = search(record, 1, "penicillin allergy anaphylaxis", client)

    assert "other_patient.pdf" not in [r.filename for r in results]
    assert results[0].text == "Allergies: penicillin (rash)."
    assert [r.filename for r in search(record, 2, "metformin", client)] == ["other_patient.pdf"]


def test_at_most_limit_results(record: Session, client: ModelClient) -> None:
    assert len(search(record, 1, "penicillin", client, limit=2)) == 2


def test_a_patient_with_no_chunks_gets_no_results(record: Session, client: ModelClient) -> None:
    record.add(Patient(id=3, mrn="SYN-00001", full_name="New Patient"))
    record.commit()

    assert search(record, 3, "penicillin", client) == []


def test_the_query_is_embedded_once_as_a_query(
    record: Session, client: ModelClient, embedder: SpyEmbedder
) -> None:
    search(record, 1, "penicillin", client)

    assert embedder.calls == [("penicillin", "query")]


def test_an_injected_query_is_only_embedded(record: Session, embedder: SpyEmbedder) -> None:
    """A query goes to the embedding model, which answers with numbers that SQL
    compares. It never becomes part of a prompt (threat M5)."""
    backend = FakeBackend()

    search(record, 1, CANARY, ModelClient(backend, embedder=embedder))

    assert embedder.calls == [(CANARY, "query")]
    assert backend.calls == []


def test_other_than_leaves_one_document_out_in_the_same_query(
    record: Session, client: ModelClient
) -> None:
    # For the contradiction check: the closest chunks of the patient's other documents.
    results = search(record, 1, "metformin twice daily", client, limit=2, other_than=1)

    assert [(r.document_id, r.page) for r in results] == [(2, 1)]
    sql = str(search_statement(1, [0.1] * 768, 5, other_than=1)
              .compile(dialect=postgresql.dialect()))
    assert "document_chunks.document_id != %(document_id_1)s" in sql


def test_postgres_filters_by_patient_and_orders_by_distance_in_one_query() -> None:
    # The tests run on SQLite (conftest.py stands in for pgvector's operator), so this
    # checks the SQL PostgreSQL gets: the filter is in the same query as the ordering.
    sql = str(search_statement(7, [0.1] * 768, 5).compile(dialect=postgresql.dialect()))

    assert "WHERE document_chunks.patient_id = %(patient_id_1)s" in sql
    assert "ORDER BY document_chunks.embedding <=> %(embedding_1)s" in sql
    assert "LIMIT %(param_1)s" in sql


# --- the endpoint ------------------------------------------------------------------


@pytest.fixture
def client_as(
    record: Session,
    client: ModelClient,
    client_for: Callable[[FastAPI], TestClient],
    monkeypatch: pytest.MonkeyPatch,
) -> Callable[[int], TestClient]:
    monkeypatch.setattr(app.search, "get_model_client", lambda: client)

    def make(user_id: int) -> TestClient:
        user = record.get(User, user_id)
        assert user is not None
        test_client = client_for(api)
        test_client.cookies.set(SESSION_COOKIE, start_session(record, user))
        return test_client

    return make


@pytest.mark.parametrize("user_id", [NURSE, CLINICIAN])
def test_assigned_staff_search_their_patient(
    client_as: Callable[[int], TestClient], user_id: int
) -> None:
    response = client_as(user_id).post("/patients/1/search", json={"query": "metformin"})

    assert response.status_code == 200
    assert response.json()[0] == {
        "document_id": 1,
        "filename": "discharge_lakeview.pdf",
        "page": 2,
        "text": "Discharge medications: metformin 500 mg by mouth twice daily.",
    }


def test_limit_defaults_to_five_and_can_be_set(
    client_as: Callable[[int], TestClient],
) -> None:
    nurse = client_as(NURSE)

    assert len(nurse.post("/patients/1/search", json={"query": "a"}).json()) == 4
    limited = nurse.post("/patients/1/search", json={"query": "a", "limit": 1})
    assert len(limited.json()) == 1


def test_another_patients_text_never_reaches_the_answer(
    client_as: Callable[[int], TestClient],
) -> None:
    response = client_as(NURSE).post("/patients/1/search",
                                     json={"query": "penicillin anaphylaxis"})

    assert "other_patient.pdf" not in response.text


@pytest.mark.parametrize("body", [
    {"query": "   "},
    {"query": "x" * 501},
    {"query": "penicillin", "limit": 21},
    {},
])
def test_a_bad_search_gets_422_without_a_model_call(
    client_as: Callable[[int], TestClient], embedder: SpyEmbedder, body: dict[str, object]
) -> None:
    assert client_as(NURSE).post("/patients/1/search", json=body).status_code == 422
    assert embedder.calls == []


def test_unassigned_staff_get_404_admins_403_and_the_signed_out_401(
    client_as: Callable[[int], TestClient],
    client_for: Callable[[FastAPI], TestClient],
    embedder: SpyEmbedder,
) -> None:
    body = {"query": "penicillin"}

    assert client_as(OTHER_NURSE).post("/patients/1/search", json=body).status_code == 404
    assert client_as(NURSE).post("/patients/99/search", json=body).status_code == 404
    assert client_as(ADMIN).post("/patients/1/search", json=body).status_code == 403
    assert client_for(api).post("/patients/1/search", json=body).status_code == 401
    assert embedder.calls == []  # access is checked before the query is embedded


def model_down() -> ModelClient:
    """A client whose embedding model never answers, retried without waiting."""

    def no_answer(text: str, purpose: EmbeddingPurpose) -> list[float]:
        raise TransientModelError("timed out")

    return ModelClient(FakeBackend(), sleep=lambda _: None, embedder=no_answer)


def not_configured() -> ModelClient:
    raise ModelError("GOOGLE_CLOUD_PROJECT must be set when MODEL_PROVIDER=vertex.")


@pytest.mark.parametrize("get_client", [model_down, not_configured])
def test_a_model_failure_gets_503_in_plain_words(
    client_as: Callable[[int], TestClient],
    monkeypatch: pytest.MonkeyPatch,
    get_client: Callable[[], ModelClient],
) -> None:
    nurse = client_as(NURSE)
    monkeypatch.setattr(app.search, "get_model_client", get_client)

    response = nurse.post("/patients/1/search", json={"query": "penicillin"})

    assert response.status_code == 503
    assert response.json()["detail"] == (
        "Search is unavailable right now. Try again in a minute; "
        "the rest of the record still works."
    )
