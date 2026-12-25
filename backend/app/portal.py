"""The patient portal: the one module that decides what a patient sees of their record.

Every endpoint is under `/portal`, guarded on its router by the patient role, and
takes the patient id from the signed-in user (`OwnPatient`), never from the path, so
there is no id to change. A document id in a path is checked against that patient and
answers 404 when it is another patient's or hidden, the same as one that does not
exist. A staff feature stays invisible here until it is added on purpose (decision
raggarwal24/015).

What a patient sees:
- Their documents, except those staff hid (`documents.visible_documents`), with no
  failure reason, page text or staff note.
- Every fact on those documents except rejected ones, as a `PortalItem`, labelled
  `verified` (approved or corrected, with who and when) or `not_yet_verified`
  (pending or unverified). Values are the fact's current values, so a corrected fact
  shows only the clinician's. An Unverified fact failed a check, often on its number
  (50 mcg read as mg), so it shows no dose, value, unit or quote (`amount_hidden`).
- Whether a fact is in an open conflict, never the rule, reasons or note.
- Plain words made by code: `plain_frequency` and `plain_route`.
- Their own concerns ("Something looks wrong") and the staff's answers, for items and
  documents they can still see (`app/concerns.py` saves them).
- The patient overview a clinician approved, while it is still current
  (`patient_overview.portal_overview`): its kept sentences, who approved it and when.

What a patient never sees: review notes, the model's values of a corrected fact,
confidence, `problems`, conflict details, clinician summaries, an overview's dropped
sentences or citations, an unapproved or out-of-date overview, page text, search,
audit details, staff emails and other patients' data. Nothing here calls the model.
"""

import datetime as dt
from collections import defaultdict
from collections.abc import Iterable
from datetime import date, datetime
from enum import StrEnum
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, Row, exists, or_, select
from sqlalchemy.orm import Session, aliased

from app.auth import require_role
from app.concerns import (
    TEXT_MAX_LENGTH,
    Concern,
    ConcernOut,
    ConcernRefused,
    ConcernStatus,
    concerns_out,
    raise_concern,
)
from app.conflicts import Conflict, ConflictStatus
from app.database import DbSession
from app.documents import file_response, visible_documents
from app.fact_review import ACCEPTED_STATUSES, FactReview, current_values
from app.facts import FactKind, FactStatus, parse_frequency, parse_route
from app.patient_overview import kept_sentences, portal_overview, user_name
from app.patients import age_on
from app.tables import Document, DocumentStatus, DocumentType, FactRow, Patient
from app.users import PatientAssignment, Role, User

# --- who is asking ------------------------------------------------------------------

PatientUser = Annotated[User, Depends(require_role(Role.patient))]


def own_patient_id(user: PatientUser) -> int:
    """The patient whose record the signed-in portal account reads: the only source
    of a patient id in this module."""
    if user.patient_id is None:  # the database's ck_users_patient_role forbids it
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account has no record.")
    return user.patient_id


OwnPatient = Annotated[int, Depends(own_patient_id)]


# --- plain words ----------------------------------------------------------------------


def plain_frequency(text: str | None) -> str | None:
    """How often, in plain words: "BID" is "2 times a day" and "daily" is "1 time a
    day". A frequency with no whole number a day ("as needed", "weekly") stays as the
    document wrote it, since "0.14 times a day" helps nobody."""
    if text is None:
        return None
    per_day = parse_frequency(text)
    if per_day is None or per_day < 1 or not per_day.is_integer():
        return text.strip() or None
    times = int(per_day)
    return "1 time a day" if times == 1 else f"{times} times a day"


_PLAIN_ROUTES = {
    "oral": "by mouth",
    "topical": "on the skin",
    "inhaled": "breathed in",
    "subcutaneous": "as a shot under the skin",
    "intravenous": "through a vein",
}


def plain_route(text: str | None) -> str | None:
    """How a medicine is taken, in plain words: "PO" and "oral" are "by mouth". A
    route with no plain wording here stays as the document wrote it."""
    if text is None:
        return None
    route = parse_route(text)
    return _PLAIN_ROUTES.get(route or "", text.strip() or None)


# --- items ------------------------------------------------------------------------------


class Verification(StrEnum):
    verified = "verified"  # approved or corrected by a clinician
    not_yet_verified = "not_yet_verified"  # pending or unverified


class PortalItem(BaseModel):
    """One fact as the patient sees it. Every value is the fact's current value."""

    fact_id: int
    kind: FactKind
    name: str
    verification: Verification
    verified_by_name: str | None  # only when verified
    verified_at: datetime | None
    corrected: bool  # the clinician changed what the computer read
    # An Unverified fact: its numbers and quote may be the mistake, so they are left
    # out, and the patient is sent to the original document.
    amount_hidden: bool
    dose: float | None
    dose_unit_text: str | None
    how_often: str | None  # `plain_frequency` of the frequency
    how_taken: str | None  # `plain_route` of the route
    active: bool | None  # False: the document says it was stopped
    reaction: str | None
    value: float | None
    value_text: str | None
    value_unit_text: str | None
    # `dt.date`: the field named `date` hides the type inside this class.
    date: dt.date | None  # when it happened, if the document says
    quote: str | None  # the document's own words; None when `amount_hidden`
    document_id: int
    doc_type: DocumentType
    document_date: dt.date  # the document's date, or its upload day without one
    page: int
    in_open_conflict: bool  # "Your records do not agree about this."
    open_concern: bool  # the patient told the clinic about this and is waiting


# The reviewer's time and name are None for a fact with no review.
ItemRow = Row[FactRow, Document, datetime, str, bool, bool]



def portal_items(db: Session, patient_id: int) -> list[PortalItem]:
    """Every fact the patient may see, in one query: not rejected, on a document not
    hidden from the portal, with its reviewer, whether an open conflict holds it, and
    whether the patient has an open concern on it. By document, then extraction order."""
    document = aliased(Document, visible_documents(patient_id).subquery())
    reviewer = aliased(User)
    in_open_conflict = exists().where(
        Conflict.status == ConflictStatus.open,
        or_(Conflict.fact_a_id == FactRow.id, Conflict.fact_b_id == FactRow.id),
    )
    open_concern = exists().where(Concern.fact_id == FactRow.id,
                                  Concern.status == ConcernStatus.open)
    rows = db.execute(
        select(FactRow, document, FactReview.reviewed_at, reviewer.full_name,
               in_open_conflict, open_concern)
        .join(document, document.id == FactRow.document_id)
        .outerjoin(FactReview, FactReview.fact_id == FactRow.id)
        .outerjoin(reviewer, reviewer.id == FactReview.reviewed_by)
        .where(FactRow.patient_id == patient_id, FactRow.status != FactStatus.rejected)
        .order_by(FactRow.document_id, FactRow.id)
    ).all()
    return [to_item(row) for row in rows]


def to_item(row: ItemRow) -> PortalItem:
    fact_row, document, reviewed_at, reviewer_name, in_open_conflict, open_concern = row
    fact = fact_row.to_fact()
    values = current_values(fact)
    verified = fact.status in ACCEPTED_STATUSES
    hidden = fact.status is FactStatus.unverified
    return PortalItem(
        fact_id=fact.stored_id,
        kind=values.kind,
        name=values.name,
        verification=Verification.verified if verified else Verification.not_yet_verified,
        verified_by_name=reviewer_name if verified else None,
        verified_at=reviewed_at if verified else None,
        corrected=fact.status is FactStatus.corrected,
        amount_hidden=hidden,
        # The unit goes with its number: "mg" read for "mcg" is the usual mistake.
        dose=None if hidden else values.dose,
        dose_unit_text=None if hidden else values.dose_unit_text,
        how_often=plain_frequency(values.frequency),
        how_taken=plain_route(values.route),
        active=values.active,
        reaction=values.reaction,
        value=None if hidden else values.value,
        value_text=None if hidden else values.value_text,
        value_unit_text=None if hidden else values.value_unit_text,
        date=values.fact_date,
        quote=None if hidden else fact.extracted.quote,
        document_id=document.id,
        doc_type=document.doc_type,
        document_date=document.dated_on,
        page=fact.extracted.page,
        in_open_conflict=bool(in_open_conflict),
        open_concern=bool(open_concern),
    )


# --- the record, by section -------------------------------------------------------------


class TestResults(BaseModel):
    """One test's results over time, newest first: "HbA1c: 7.2 % on 2 Oct 2026, 7.9 %
    on 3 Jun 2026"."""

    __test__ = False  # not a pytest class, despite the name

    name: str  # as the newest result names it
    results: list[PortalItem]


class PortalRecord(BaseModel):
    medicines: list[PortalItem]  # not stopped
    stopped_medicines: list[PortalItem]
    allergies: list[PortalItem]
    conditions: list[PortalItem]
    test_results: list[TestResults]  # by test name


def _verified_first(items: Iterable[PortalItem]) -> list[PortalItem]:
    return sorted(items, key=lambda i: (i.verification is not Verification.verified,
                                        i.name.lower(), i.fact_id))


def _newest_first(items: Iterable[PortalItem]) -> list[PortalItem]:
    return sorted(items, key=lambda i: (i.date or i.document_date, i.fact_id), reverse=True)


def portal_record(items: list[PortalItem]) -> PortalRecord:
    """The items in the five sections of the My health page. Verified items come first
    in each list. Test results are grouped by name in any letter case, and each group
    is a history, so it stays newest first whatever its labels."""
    by_kind: dict[FactKind, list[PortalItem]] = defaultdict(list)
    for item in items:
        by_kind[item.kind].append(item)
    medicines = by_kind[FactKind.medication]
    tests: dict[str, list[PortalItem]] = defaultdict(list)
    for item in by_kind[FactKind.lab_result]:
        tests[item.name.strip().lower()].append(item)
    groups = [_newest_first(results) for _, results in sorted(tests.items())]
    return PortalRecord(
        medicines=_verified_first(i for i in medicines if i.active is not False),
        stopped_medicines=_verified_first(i for i in medicines if i.active is False),
        allergies=_verified_first(by_kind[FactKind.allergy]),
        conditions=_verified_first(by_kind[FactKind.diagnosis]),
        test_results=[TestResults(name=group[0].name, results=group) for group in groups],
    )


# --- documents and history --------------------------------------------------------------


class DocumentState(StrEnum):
    being_read = "being_read"  # Queued or Reading
    ready = "ready"  # Done
    checking = "checking"  # Failed: "Your clinic is checking this file"


_STATES = {
    DocumentStatus.queued: DocumentState.being_read,
    DocumentStatus.reading: DocumentState.being_read,
    DocumentStatus.done: DocumentState.ready,
    DocumentStatus.failed: DocumentState.checking,
}


class PortalDocument(BaseModel):
    id: int
    filename: str
    doc_type: DocumentType
    document_date: date  # its own date, or its upload day (`dated_by`)
    dated_by: Literal["document", "upload"]
    added_at: datetime
    added_by_name: str
    added_by_role: Role
    state: DocumentState
    item_count: int  # facts the patient sees on it
    verified_count: int
    open_concern: bool  # an open concern about the whole document


class HistoryEntry(BaseModel):
    document: PortalDocument
    items: list[PortalItem]


def portal_documents(
    db: Session, patient_id: int, items: list[PortalItem]
) -> list[PortalDocument]:
    """The patient's visible documents, newest first by their date, each counting the
    `items` read from it."""
    counts: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for item in items:
        counts[item.document_id][0] += 1
        counts[item.document_id][1] += item.verification is Verification.verified
    document = aliased(Document, visible_documents(patient_id).subquery())
    open_concern = exists().where(Concern.document_id == document.id,
                                  Concern.fact_id.is_(None),
                                  Concern.status == ConcernStatus.open)
    rows = db.execute(
        select(document, User.full_name, User.role, open_concern)
        .join(User, User.id == document.uploaded_by)
    ).all()
    out = [
        PortalDocument(
            id=doc.id,
            filename=doc.filename,
            doc_type=doc.doc_type,
            document_date=doc.dated_on,
            dated_by="document" if doc.document_date else "upload",
            added_at=doc.created_at,
            added_by_name=name,
            added_by_role=role,
            state=_STATES[doc.status],
            item_count=counts[doc.id][0],
            verified_count=counts[doc.id][1],
            open_concern=bool(concern),
        )
        for doc, name, role, concern in rows
    ]
    return sorted(out, key=lambda d: (d.document_date, d.added_at, d.id), reverse=True)


# --- the profile ------------------------------------------------------------------------


class CareTeamMember(BaseModel):
    name: str
    role: Role  # nurse or clinician; never an email


class ItemCounts(BaseModel):
    verified: int
    not_yet_verified: int


class PortalProfile(BaseModel):
    full_name: str
    date_of_birth: date | None
    age: int | None
    sex: str | None
    mrn: str  # the patient's own number, which they need to call the clinic
    care_team: list[CareTeamMember]
    counts: ItemCounts
    open_concern_count: int  # concerns waiting for the clinic
    answered_concern_count: int  # "Your clinic answered 1 message."


def care_team(db: Session, patient_id: int) -> list[CareTeamMember]:
    """The active nurses and clinicians assigned to the patient, by name. An admin
    who is assigned is left out: admins never see the record."""
    rows = db.execute(
        select(User.full_name, User.role)
        .join(PatientAssignment, PatientAssignment.user_id == User.id)
        .where(PatientAssignment.patient_id == patient_id, User.is_active,
               User.role.in_((Role.nurse, Role.clinician)))
        .order_by(User.full_name, User.id)
    ).all()
    return [CareTeamMember(name=name, role=role) for name, role in rows]


# --- endpoints --------------------------------------------------------------------------

# The patient check sits on the router, so a route added here later cannot forget it.
router = APIRouter(
    prefix="/portal", tags=["portal"], dependencies=[Depends(require_role(Role.patient))]
)


@router.get("/me")
def my_profile(patient_id: OwnPatient, db: DbSession) -> PortalProfile:
    patient = db.get(Patient, patient_id)
    if patient is None:  # users.patient_id is a foreign key, so only a broken database
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found.")
    items = portal_items(db, patient_id)
    verified = sum(i.verification is Verification.verified for i in items)
    concerns = my_concerns(patient_id, db)
    return PortalProfile(
        full_name=patient.full_name,
        date_of_birth=patient.date_of_birth,
        age=age_on(patient.date_of_birth, date.today()),
        sex=patient.sex,
        mrn=patient.mrn,
        care_team=care_team(db, patient_id),
        counts=ItemCounts(verified=verified, not_yet_verified=len(items) - verified),
        open_concern_count=sum(c.status is ConcernStatus.open for c in concerns),
        answered_concern_count=sum(c.status is ConcernStatus.answered for c in concerns),
    )


@router.get("/record")
def my_record(patient_id: OwnPatient, db: DbSession) -> PortalRecord:
    return portal_record(portal_items(db, patient_id))


@router.get("/documents")
def my_documents(patient_id: OwnPatient, db: DbSession) -> list[PortalDocument]:
    return portal_documents(db, patient_id, portal_items(db, patient_id))


@router.get("/history")
def my_history(patient_id: OwnPatient, db: DbSession) -> list[HistoryEntry]:
    """One entry per visible document, newest first, with every item read from it."""
    items = portal_items(db, patient_id)
    by_document: dict[int, list[PortalItem]] = defaultdict(list)
    for item in items:
        by_document[item.document_id].append(item)
    return [HistoryEntry(document=document, items=by_document[document.id])
            for document in portal_documents(db, patient_id, items)]


class PortalOverview(BaseModel):
    """The approved overview, as the patient reads it: its kept sentences only."""

    sentences: list[str]
    approved_by_name: str
    approved_at: datetime


@router.get("/overview")
def my_overview(patient_id: OwnPatient, db: DbSession) -> PortalOverview | None:
    """The overview a clinician approved and that is still current, or null."""
    overview = portal_overview(db, patient_id)
    if overview is None or overview.approved_at is None:
        return None
    return PortalOverview(sentences=kept_sentences(db, overview),
                          approved_by_name=user_name(db, overview.approved_by),
                          approved_at=overview.approved_at)


@router.get("/documents/{document_id}/file")
def my_document_file(document_id: int, patient_id: OwnPatient, db: DbSession) -> FileResponse:
    """The original file of one of the patient's visible documents. Another patient's
    document, a hidden one and an unknown id all answer the same 404."""
    document = db.scalar(visible_documents(patient_id).where(Document.id == document_id))
    if document is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found.")
    return file_response(document)


def _visible_concerns(patient_id: int) -> list[ColumnElement[bool]]:
    """The patient's concerns about documents they can still see. Hiding a document
    takes its concerns out of the portal with it; staff still see them."""
    shown = visible_documents(patient_id).with_only_columns(Document.id)
    return [Concern.patient_id == patient_id, Concern.document_id.in_(shown)]


@router.get("/concerns")
def my_concerns(patient_id: OwnPatient, db: DbSession) -> list[ConcernOut]:
    """The patient's concerns, newest first, with the clinic's answers."""
    return concerns_out(db, *_visible_concerns(patient_id))


class NewConcern(BaseModel):
    """Exactly one of `fact_id` and `document_id`, and the patient's message."""

    fact_id: int | None = None
    document_id: int | None = None
    # Bounded to limit the request; `raise_concern` gives the message the user reads.
    message: str = Field(max_length=10 * TEXT_MAX_LENGTH)


@router.post("/concerns", status_code=status.HTTP_201_CREATED)
def tell_the_clinic(details: NewConcern, user: PatientUser, db: DbSession) -> ConcernOut:
    """"Something looks wrong": saves the patient's concern. 404 for an item they cannot
    see, 409 when one is already open on it, 422 for a blank or long message, and 429
    past 20 in a day."""
    try:
        concern = raise_concern(db, user, fact_id=details.fact_id,
                                document_id=details.document_id, message=details.message)
    except ConcernRefused as refused:
        db.rollback()
        raise HTTPException(refused.status_code, str(refused)) from None
    return concerns_out(db, Concern.id == concern.id)[0]
