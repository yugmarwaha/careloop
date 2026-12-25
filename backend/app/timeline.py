"""The patient's timeline (mock-up 7): what each document established, in date order.

The timeline shows only accepted facts, the approved and corrected ones from
`fact_review.accepted_facts`, the same facts the summary is built from. Each entry is
one document, so the clinician sees which source said what and when. A document that
still has facts waiting for review is listed too, with their count, so nothing on the
record is silently missing; its waiting facts are not shown until a clinician accepts
them. Rejected facts never appear.

An entry is dated by the document's date, the one the nurse gave or the one reading
found. A document with no date is placed by when it was uploaded, and says so, so the
order is never a guess presented as fact.

The endpoint is `GET /patients/{patient_id}/timeline`, for nurses and clinicians
assigned to the patient.
"""

from collections import defaultdict
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import require_patient_access
from app.database import DbSession
from app.fact_review import WAITING_STATUSES, accepted_facts, current_values
from app.facts import FactKind, FactStatus, FactValues
from app.tables import Document, DocumentType, FactRow
from app.users import User

router = APIRouter(tags=["timeline"])
PatientStaff = Annotated[User, Depends(require_patient_access)]

# The order kinds are listed within an entry, as in mock-up 7: what the patient has,
# then what they react to, then what they take, then what was measured.
KIND_ORDER = [FactKind.diagnosis, FactKind.allergy, FactKind.medication, FactKind.lab_result]


class TimelineFact(BaseModel):
    id: int
    kind: FactKind
    corrected: bool  # the values are a clinician's correction, not the model's
    values: FactValues  # the values in use now


class TimelineEntry(BaseModel):
    document_id: int
    filename: str
    doc_type: DocumentType
    date: date
    # "document": the document's own date. "upload": it has none, so the upload day.
    dated_by: Literal["document", "upload"]
    waiting_count: int  # facts on this document still pending or unverified
    facts: list[TimelineFact]  # accepted facts, in KIND_ORDER, then extraction order


def timeline(db: Session, patient_id: int) -> list[TimelineEntry]:
    """The patient's documents that have accepted or waiting facts, oldest first."""
    by_document: dict[int, list[TimelineFact]] = defaultdict(list)
    for accepted in accepted_facts(db, patient_id):
        fact = accepted.fact
        values = current_values(fact)
        by_document[accepted.document_id].append(TimelineFact(
            id=fact.stored_id,
            kind=values.kind,
            corrected=fact.status is FactStatus.corrected,
            values=values,
        ))

    waiting: dict[int, int] = {
        document_id: count
        for document_id, count in db.execute(
            select(FactRow.document_id, func.count(FactRow.id))
            .where(FactRow.patient_id == patient_id, FactRow.status.in_(WAITING_STATUSES))
            .group_by(FactRow.document_id)
        )
    }

    shown = set(by_document) | set(waiting)
    if not shown:
        return []
    documents = db.scalars(select(Document).where(Document.id.in_(shown))).all()

    entries = []
    for document in documents:
        facts = sorted(by_document.get(document.id, []), key=lambda f: KIND_ORDER.index(f.kind))
        entries.append(TimelineEntry(
            document_id=document.id,
            filename=document.filename,
            doc_type=document.doc_type,
            date=document.dated_on,
            dated_by="document" if document.document_date else "upload",
            waiting_count=waiting.get(document.id, 0),
            facts=facts,
        ))
    # Oldest first; documents of the same day in upload order.
    return sorted(entries, key=lambda e: (e.date, e.document_id))


@router.get("/patients/{patient_id}/timeline")
def get_timeline(patient_id: int, _: PatientStaff, db: DbSession) -> list[TimelineEntry]:
    return timeline(db, patient_id)
