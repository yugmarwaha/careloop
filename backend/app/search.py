"""Evidence search: the passages of one patient's documents closest to a question.

`search(db, patient_id, query, client)` embeds the query as a search and returns the
patient's chunks (`app.chunks`) nearest to it, closest first, each with its document's
name and page so the clinician can open the source. The search decides nothing: it
finds text, and a person judges it.

Patient scoping is this module's job and no caller's. `search_statement` is the one
query: it filters `WHERE patient_id = ...` and orders by vector distance in the same
SQL, so another patient's chunk never enters the results however close it is, and no
caller can forget a filter applied afterwards (threats R1 and R2). The distance is
cosine distance, which ignores a vector's length and compares only its direction.
The contradiction check (`app.contradictions`) searches through the same function,
leaving out the document it is checking with `other_than`, in the same SQL.

The endpoint is `POST /patients/{patient_id}/search` for nurses and clinicians
assigned to the patient. The question goes in the body, not the URL, so it never lands
in nginx's or uvicorn's access log (decision sbhargava24/012). If the embedding model
cannot answer, the search answers 503 and the rest of the record keeps working.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.auth import require_patient_access
from app.chunks import DocumentChunkRow
from app.database import DbSession
from app.model_client import ModelClient, ModelError, get_model_client
from app.tables import Document
from app.users import User

router = APIRouter(tags=["search"])
PatientStaff = Annotated[User, Depends(require_patient_access)]

DEFAULT_LIMIT = 5
MAX_LIMIT = 20
MAX_QUERY_CHARS = 500

UNAVAILABLE = (
    "Search is unavailable right now. Try again in a minute; the rest of the record "
    "still works."
)


class SearchResult(BaseModel):
    document_id: int
    filename: str
    page: int  # the page to open; a chunk never spans two
    text: str  # the chunk as stored, shown as plain text, never as HTML (threat R4)


def search(
    db: Session, patient_id: int, query: str, client: ModelClient, limit: int = DEFAULT_LIMIT,
    *, other_than: int | None = None,
) -> list[SearchResult]:
    """The patient's `limit` chunks closest to `query`, closest first; ties in the
    order the chunks were stored. `other_than`, a document id, leaves that document's
    chunks out, for the contradiction check, which looks for related text in the
    patient's other documents. Raises `ModelError` if the query cannot be embedded.
    Checks no access: the caller has checked the user may see the patient."""
    [vector] = client.embed([query], purpose="query")
    rows = db.execute(search_statement(patient_id, vector, limit, other_than=other_than))
    return [
        SearchResult(document_id=chunk.document_id, filename=filename, page=chunk.page,
                     text=chunk.text)
        for chunk, filename in rows
    ]


def search_statement(
    patient_id: int, vector: list[float], limit: int, *, other_than: int | None = None
) -> Select[DocumentChunkRow, str]:
    """The one search query: the patient filter, any document left out, and the
    distance order in one SQL statement, so `limit` results come back whenever the
    patient has that many other chunks. Exact (no vector index), which suits a few
    hundred chunks per patient (decision sbhargava24/009)."""
    query = (
        select(DocumentChunkRow, Document.filename)
        .join(Document, Document.id == DocumentChunkRow.document_id)
        .where(DocumentChunkRow.patient_id == patient_id)
    )
    if other_than is not None:
        query = query.where(DocumentChunkRow.document_id != other_than)
    return query.order_by(
        DocumentChunkRow.embedding.cosine_distance(vector), DocumentChunkRow.id
    ).limit(limit)


class SearchRequest(BaseModel):
    query: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUERY_CHARS)
    ]
    limit: int = Field(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT)


@router.post("/patients/{patient_id}/search")
def post_search(
    patient_id: int, request: SearchRequest, _: PatientStaff, db: DbSession
) -> list[SearchResult]:
    try:
        return search(db, patient_id, request.query, get_model_client(), request.limit)
    except ModelError as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, UNAVAILABLE) from error
