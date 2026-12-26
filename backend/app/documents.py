"""The document endpoints: upload, list, get, download, page text, Retry, and hiding a
document from the patient portal.

An upload is checked (`app.uploads`), stored, saved as a Queued `documents` row, and
queued for the worker (`app.queue`); the request answers before reading starts. If
the queue cannot be reached, the document is saved as Failed with a reason, so the
user can press Retry instead of uploading again.

`status_count` counts a patient's documents in some statuses, as a subquery, so the
patient list shows each patient's Failed documents and the workspace knows when any
is still being read, in the list's one query.

A document is shown in the patient's portal unless staff hid it, with a reason
(`set_portal_visibility`). `visible_documents` is the one query for the documents a
patient may see, so the portal and the patient overview cannot disagree about it.

Access goes through `app.auth`: nurses and clinicians assigned to the patient only.
Admins get 403 before any lookup. A document the user may not see answers 404, the
same as one that does not exist, so ids cannot be probed.
"""

import logging
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from redis.exceptions import RedisError
from sqlalchemy import (
    ScalarSelect,
    Select,
    SQLColumnExpression,
    and_,
    func,
    or_,
    select,
    update,
)
from sqlalchemy.orm import Session, aliased

from app.audit import AuditAction, record_audit
from app.auth import check_patient_access, require_patient_access, require_role
from app.config import get_settings
from app.database import DbSession
from app.facts import TextSource
from app.queue import JOB_TIMEOUT_SECONDS, enqueue_reading
from app.tables import Document, DocumentPageRow, DocumentStatus, DocumentType, FactRow
from app.uploads import (
    CheckedUpload,
    UploadRefused,
    check_upload,
    discard,
    path_of,
    store,
)
from app.users import Role, User

log = logging.getLogger(__name__)

router = APIRouter(tags=["documents"])

# Who may use these routes at all; the patient assignment is checked per request.
Staff = Annotated[User, Depends(require_role(Role.nurse, Role.clinician))]
PatientStaff = Annotated[User, Depends(require_patient_access)]


class DocumentOut(BaseModel):
    """One row of the patient's document list (mock-up 3)."""

    id: int
    patient_id: int
    filename: str
    mime_type: str
    doc_type: DocumentType
    document_date: date | None
    status: DocumentStatus
    failure_reason: str | None
    uploaded_by: int
    uploaded_by_name: str
    fact_count: int
    created_at: datetime
    updated_at: datetime
    # Set while the document is hidden from the patient's portal: when, who, and why.
    portal_hidden_at: datetime | None
    portal_hidden_by_name: str | None
    portal_hidden_reason: str | None


def _documents_out(db: Session, *where: Any) -> list[DocumentOut]:
    """The documents matching `where`, newest first, each with its uploader's name,
    its number of facts, and who hid it from the portal, if anyone did."""
    fact_count = (
        select(func.count(FactRow.id))
        .where(FactRow.document_id == Document.id)
        .correlate(Document)
        .scalar_subquery()
    )
    hider = aliased(User)
    rows = db.execute(
        select(Document, User.full_name, fact_count, hider.full_name)
        .join(User, User.id == Document.uploaded_by)
        .outerjoin(hider, hider.id == Document.portal_hidden_by)
        .where(*where)
        .order_by(Document.created_at.desc(), Document.id.desc())
    ).all()
    return [
        DocumentOut(
            id=doc.id,
            patient_id=doc.patient_id,
            filename=doc.filename,
            mime_type=doc.mime_type,
            doc_type=doc.doc_type,
            document_date=doc.document_date,
            status=doc.status,
            failure_reason=doc.failure_reason,
            uploaded_by=doc.uploaded_by,
            uploaded_by_name=name,
            fact_count=count,
            created_at=doc.created_at,
            updated_at=doc.updated_at,
            portal_hidden_at=doc.portal_hidden_at,
            portal_hidden_by_name=hidden_by,
            portal_hidden_reason=doc.portal_hidden_reason,
        )
        for doc, name, count, hidden_by in rows
    ]


# The statuses of a document the worker has not finished with.
READING_STATUSES = (DocumentStatus.queued, DocumentStatus.reading)


def status_count(
    patient_id: SQLColumnExpression[int], statuses: tuple[DocumentStatus, ...]
) -> ScalarSelect[int]:
    """How many of a patient's documents are in `statuses`, as a subquery correlated to
    the query it is placed in: `select(Patient, status_count(Patient.id, (failed,)))`."""
    return (
        select(func.count(Document.id))
        .where(Document.patient_id == patient_id, Document.status.in_(statuses))
        .correlate_except(Document)
        .scalar_subquery()
    )


def visible_documents(patient_id: int) -> Select[Document]:
    """The patient's documents that staff have not hidden from the portal: everything a
    patient may see comes from these, and so does the patient overview's facts. A
    `select` to filter, join or count further, such as `.subquery()` for joins."""
    return select(Document).where(
        Document.patient_id == patient_id, Document.portal_hidden_at.is_(None)
    )


HIDDEN_REASON_MAX_LENGTH = 1000


class VisibilityRefused(Exception):
    """A hiding or showing that cannot be made. `str(error)` is the plain-words
    message; `conflict` is True when the document is already in the asked state (409),
    and False when the request is wrong (422). Nothing was saved."""

    def __init__(self, message: str, *, conflict: bool) -> None:
        super().__init__(message)
        self.conflict = conflict


def set_portal_visibility(
    db: Session, user: User, document: Document, hidden: bool, reason: str | None = None
) -> None:
    """Hides `document` from its patient's portal, with a reason of 1 to 1,000
    characters after trimming, or shows it again. Saves the change and its audit entry
    in one commit. The caller has checked that `user` may see the document."""
    if hidden:
        reason = (reason or "").strip()
        if not reason:
            raise VisibilityRefused(
                "Write why the patient should not see this document.", conflict=False
            )
        if len(reason) > HIDDEN_REASON_MAX_LENGTH:
            raise VisibilityRefused(
                f"The reason can have at most {HIDDEN_REASON_MAX_LENGTH:,} characters.",
                conflict=False,
            )
        values: dict[str, Any] = {
            "portal_hidden_at": datetime.now(UTC),
            "portal_hidden_by": user.id,
            "portal_hidden_reason": reason,
        }
        in_other_state = Document.portal_hidden_at.is_(None)
    else:
        values = {"portal_hidden_at": None, "portal_hidden_by": None,
                  "portal_hidden_reason": None}
        in_other_state = Document.portal_hidden_at.is_not(None)
    # One statement that changes the document only from the other state, so two
    # clicks at once save one change and one audit entry. `updated_at` keeps its
    # value: Retry reads it as the time the worker last touched the document.
    changed = db.execute(
        update(Document)
        .where(Document.id == document.id, in_other_state)
        .values(**values, updated_at=Document.updated_at)
        .returning(Document.id)
        .execution_options(synchronize_session=False)
    ).scalar_one_or_none()
    if changed is None:
        db.rollback()
        state = "hidden from" if hidden else "shown in"
        raise VisibilityRefused(
            f"This document is already {state} the patient's portal.", conflict=True
        )
    if hidden:
        record_audit(db, user, AuditAction.document_hidden_from_portal, document.id,
                     patient_id=document.patient_id, details={"reason": reason})
    else:
        record_audit(db, user, AuditAction.document_shown_in_portal, document.id,
                     patient_id=document.patient_id)
    db.commit()
    db.refresh(document)


def _document_out(db: Session, document_id: int) -> DocumentOut:
    return _documents_out(db, Document.id == document_id)[0]


def _visible_document(db: Session, user: User, document_id: int) -> Document:
    """The document, if `user` may see its patient; otherwise 404."""
    document = db.get(Document, document_id)
    if document is not None:
        try:
            check_patient_access(db, user, document.patient_id)
        except HTTPException:
            document = None
    if document is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found.")
    return document


def _check_upload_limit(db: Session, user: User) -> None:
    """Each user may upload `UPLOAD_LIMIT_PER_DAY` documents in any 24 hours, which
    caps what one account can spend on the model (docs/proposal.md, threats)."""
    limit = get_settings().upload_limit_per_day
    since = datetime.now(UTC) - timedelta(hours=24)
    # Two uploads at the same moment can both pass at limit - 1. That is accepted: the
    # cap bounds cost, and one extra document does not change that.
    recent = db.scalar(
        select(func.count(Document.id)).where(
            Document.uploaded_by == user.id, Document.created_at >= since
        )
    )
    if (recent or 0) >= limit:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"You have uploaded {limit} documents in the last 24 hours, the most "
            "allowed. Try again later.",
        )


def _queue_reading(db: Session, document: Document) -> None:
    """Hands a Queued document to the worker. If Redis is down, the document is
    marked Failed instead, so it does not wait as Queued for a job that never comes."""
    try:
        enqueue_reading(document.id)
    except RedisError:
        log.exception("Could not queue document %s", document.id)
        document.status = DocumentStatus.failed
        document.failure_reason = (
            f"{document.filename} could not be queued for reading. "
            "The file is saved; try Retry."
        )
        db.commit()


@router.post("/patients/{patient_id}/documents", status_code=status.HTTP_201_CREATED)
def upload_document(
    patient_id: int,
    user: PatientStaff,
    db: DbSession,
    file: UploadFile,
    doc_type: Annotated[DocumentType, Form()] = DocumentType.unknown,
    document_date: Annotated[date | None, Form()] = None,
) -> DocumentOut:
    """Stores a PDF, PNG or JPG of up to 10 MB and queues it for reading. A refused
    file stores and queues nothing."""
    _check_upload_limit(db, user)
    try:
        upload = check_upload(file.file, file.filename)
    except UploadRefused as refused:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(refused)) from None

    document = save_upload(db, patient_id, upload, user.id, doc_type, document_date)
    _queue_reading(db, document)
    return _document_out(db, document.id)


def save_upload(
    db: Session,
    patient_id: int,
    upload: CheckedUpload,
    uploaded_by: int,
    doc_type: DocumentType = DocumentType.unknown,
    document_date: date | None = None,
) -> Document:
    """Stores a checked file and commits its Queued `documents` row: how every document
    enters CareLoop, from an upload or from the evaluation. Queueing it is the caller's
    choice. If the row cannot be saved, the file is deleted again."""
    storage_path = store(patient_id, upload)
    document = Document(
        patient_id=patient_id,
        filename=upload.filename,
        mime_type=upload.mime_type,
        storage_path=storage_path,
        doc_type=doc_type,
        document_date=document_date,
        status=DocumentStatus.queued,
        uploaded_by=uploaded_by,
    )
    db.add(document)
    try:
        db.commit()
    except Exception:
        db.rollback()
        discard(storage_path)  # no row points at it, so nothing could ever read it
        raise
    return document


@router.get("/patients/{patient_id}/documents")
def list_documents(patient_id: int, _: PatientStaff, db: DbSession) -> list[DocumentOut]:
    return _documents_out(db, Document.patient_id == patient_id)


@router.get("/documents/{document_id}")
def get_document(document_id: int, user: Staff, db: DbSession) -> DocumentOut:
    return _document_out(db, _visible_document(db, user, document_id).id)


@router.get("/documents/{document_id}/file")
def download_document(document_id: int, user: Staff, db: DbSession) -> FileResponse:
    return file_response(_visible_document(db, user, document_id))


def file_response(document: Document) -> FileResponse:
    """The original file of a document the caller has checked the user may see: the
    one way a stored file leaves CareLoop, for staff and the portal alike. Its type was
    checked from its content at upload, so the browser may show it inline; `nosniff`
    stops it guessing another type. 404 when the file is missing from the volume."""
    path = path_of(document.storage_path)
    if not path.is_file():
        log.error("File of document %s is missing at %s", document.id, path)
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The file for this document is missing.")
    return FileResponse(
        path,
        media_type=document.mime_type,
        filename=document.filename,
        content_disposition_type="inline",
        headers={"X-Content-Type-Options": "nosniff"},
    )


class PageOut(BaseModel):
    """One page's text, as the evidence check read it. The fact review screen shows it
    beside the facts and highlights each quote in it. Plain text: the screen never
    renders it as HTML, since it comes from an uploaded file."""

    page: int
    text: str
    source: TextSource  # `transcription` when the model wrote it from an image


@router.get("/documents/{document_id}/pages/{page}")
def get_page(document_id: int, page: int, user: Staff, db: DbSession) -> PageOut:
    """The text of one page of a read document. A page that was never read, because the
    document is still waiting or failed, or because it has no such page, answers 404."""
    document = _visible_document(db, user, document_id)
    row = db.scalar(
        select(DocumentPageRow).where(
            DocumentPageRow.document_id == document.id, DocumentPageRow.page == page
        )
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This page has no text to show.")
    return PageOut(page=row.page, text=row.text, source=row.source)


@router.post("/documents/{document_id}/retry")
def retry_document(document_id: int, user: Staff, db: DbSession) -> DocumentOut:
    """Queues the saved file again. Allowed for a Failed document, and for one left
    Queued or Reading for longer than the job timeout: its job was lost (Redis
    restarted) or its worker died mid-read (docs/decisions/ymarwaha/006-worker.md).
    Requeueing one that was only waiting is harmless: the worker claims each
    document once, so the extra job finds nothing to do."""
    document = _visible_document(db, user, document_id)
    stuck_before = datetime.now(UTC) - timedelta(seconds=JOB_TIMEOUT_SECONDS)
    # One statement, so a double click queues the document once.
    requeued = db.execute(
        update(Document)
        .where(
            Document.id == document.id,
            or_(
                Document.status == DocumentStatus.failed,
                and_(
                    Document.status.in_([DocumentStatus.queued, DocumentStatus.reading]),
                    Document.updated_at < stuck_before,
                ),
            ),
        )
        .values(status=DocumentStatus.queued, failure_reason=None, reading_job_id=None)
        .returning(Document.id)
        # The refresh below reloads the row, so skip matching the WHERE in Python.
        .execution_options(synchronize_session=False)
    ).scalar_one_or_none()
    db.commit()
    if requeued is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Only a Failed document, or one waiting for over 10 minutes, can be retried.",
        )
    db.refresh(document)
    _queue_reading(db, document)
    return _document_out(db, document.id)


class PortalVisibility(BaseModel):
    hidden: bool
    # Needed only to hide. Bounded here to limit the request; `set_portal_visibility`
    # checks the trimmed length and gives the message the user reads.
    reason: str | None = Field(default=None, max_length=10 * HIDDEN_REASON_MAX_LENGTH)


@router.post("/documents/{document_id}/portal-visibility")
def change_portal_visibility(
    document_id: int, details: PortalVisibility, user: Staff, db: DbSession
) -> DocumentOut:
    """Hides the document from the patient's portal, or shows it again. 409 when it is
    already in that state, and 422 for a missing or too long reason."""
    document = _visible_document(db, user, document_id)
    try:
        set_portal_visibility(db, user, document, details.hidden, details.reason)
    except VisibilityRefused as refused:
        code = (status.HTTP_409_CONFLICT if refused.conflict
                else status.HTTP_422_UNPROCESSABLE_CONTENT)
        raise HTTPException(code, str(refused)) from None
    return _document_out(db, document.id)
