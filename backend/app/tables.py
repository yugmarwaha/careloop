"""The PostgreSQL tables for patients, documents and facts.

The `facts` table follows `app.facts.Fact`: each top-level scalar field of `Fact` is a
column (the ones queries filter on), and each nested model (`extracted`, `correction`)
is a JSONB column. `test_tables.py` fails if the two drift apart, so a field change
starts in `app/facts.py`.

The users and patient-assignment tables are in `app/users.py`.
"""

from datetime import date, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base, created_at_column, enum_column
from app.facts import Fact, FactStatus, TextSource, Unit
from app.users import User

# JSONB on PostgreSQL; plain JSON elsewhere, so the models also work in tests.
JsonB = JSON().with_variant(JSONB(), "postgresql")


class DocumentType(StrEnum):
    prescription = "prescription"
    lab_report = "lab_report"
    discharge_summary = "discharge_summary"
    unknown = "unknown"  # "Detect automatically" until reading finishes


class DocumentStatus(StrEnum):
    queued = "queued"
    reading = "reading"
    done = "done"
    failed = "failed"  # failure_reason says why


class Patient(Base):
    __tablename__ = "patients"

    id: Mapped[int] = mapped_column(primary_key=True)
    mrn: Mapped[str] = mapped_column(String(32), unique=True)  # synthetic, "SYN-00412"
    full_name: Mapped[str] = mapped_column(String(200))
    date_of_birth: Mapped[date | None] = mapped_column(Date)
    sex: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = created_at_column()


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        # Lets facts point at (document, patient) as a pair; see FactRow.
        UniqueConstraint("id", "patient_id"),
        # Hidden from the portal means when, by whom and why, all three or none.
        CheckConstraint(
            "(portal_hidden_at IS NULL) = (portal_hidden_by IS NULL) "
            "AND (portal_hidden_at IS NULL) = (portal_hidden_reason IS NULL)",
            name="ck_documents_portal_hidden",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    filename: Mapped[str] = mapped_column(String(255))  # as uploaded
    mime_type: Mapped[str] = mapped_column(String(64))  # from the content, not the name
    storage_path: Mapped[str] = mapped_column(String(500))  # inside the uploads volume
    doc_type: Mapped[DocumentType] = mapped_column(
        enum_column(DocumentType), default=DocumentType.unknown
    )
    document_date: Mapped[date | None] = mapped_column(Date)  # "Document date (if known)"
    status: Mapped[DocumentStatus] = mapped_column(
        enum_column(DocumentStatus), default=DocumentStatus.queued
    )
    reading_job_id: Mapped[str | None] = mapped_column(String(255))
    failure_reason: Mapped[str | None] = mapped_column(Text)  # plain words for the user
    uploaded_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    # Set while staff keep the document out of the patient's portal, such as one filed
    # under the wrong patient. Shown by default (decision raggarwal24/015);
    # `app.documents.set_portal_visibility` is the only code that changes these.
    portal_hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    portal_hidden_by: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    portal_hidden_reason: Mapped[str | None] = mapped_column(String(1000))

    @property
    def dated_on(self) -> date:
        """The day the document is placed on: its own date, or, when it has none, the
        day it was uploaded. The timeline orders by it, and rule C3 compares by it."""
        return self.document_date or self.created_at.date()


class ExtractionRunRow(Base):
    """One reading of a document; see `app.facts.ExtractionRun`."""

    __tablename__ = "extraction_runs"
    # Lets facts point at (run, document) as a pair; see FactRow.
    __table_args__ = (UniqueConstraint("id", "document_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id"), index=True)
    model_name: Mapped[str] = mapped_column(String(64))
    prompt_version: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = created_at_column()


class DocumentPageRow(Base):
    """The text of one page; see `app.facts.DocumentPage`."""

    __tablename__ = "document_pages"
    __table_args__ = (UniqueConstraint("document_id", "page"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id"))
    page: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    source: Mapped[TextSource] = mapped_column(enum_column(TextSource))


class FactRow(Base):
    """One stored fact; `to_fact()` turns it into the `app.facts.Fact` the rest of the
    app uses, so no caller reads the JSONB columns directly."""

    __tablename__ = "facts"
    __table_args__ = (
        Index("ix_facts_patient_status", "patient_id", "status"),
        # So a conflict can require that both its facts are its patient's.
        UniqueConstraint("id", "patient_id"),
        # Access control filters facts by patient_id, so the database guarantees it is
        # the patient of the fact's document, and that the run read that document.
        ForeignKeyConstraint(
            ["document_id", "patient_id"], ["documents.id", "documents.patient_id"]
        ),
        ForeignKeyConstraint(
            ["run_id", "document_id"], ["extraction_runs.id", "extraction_runs.document_id"]
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(Integer)
    document_id: Mapped[int] = mapped_column(Integer, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"))
    status: Mapped[FactStatus] = mapped_column(
        enum_column(FactStatus), default=FactStatus.pending
    )
    times_per_day: Mapped[float | None] = mapped_column(Float)
    dose_unit: Mapped[Unit | None] = mapped_column(enum_column(Unit))
    value_unit: Mapped[Unit | None] = mapped_column(enum_column(Unit))
    normalized_name: Mapped[str | None] = mapped_column(String(200), index=True)
    drug_class: Mapped[str | None] = mapped_column(String(100))
    extracted: Mapped[dict[str, Any]] = mapped_column(JsonB)
    correction: Mapped[dict[str, Any] | None] = mapped_column(JsonB)
    problems: Mapped[list[str]] = mapped_column(JsonB, default=list, server_default="[]")

    @classmethod
    def from_fact(cls, fact: Fact) -> "FactRow":
        # A new fact has no id yet; the database assigns one on insert.
        data = fact.model_dump(mode="json")
        if data["id"] is None:
            del data["id"]
        return cls(**data)

    def update_from(self, fact: Fact) -> None:
        """Writes `fact` back to this row, for code that changes a stored fact, such as
        a review. The id and the fact's place (run, document, patient) never change."""
        data = fact.model_dump(mode="json", exclude={"id", "run_id", "document_id", "patient_id"})
        for name, value in data.items():
            setattr(self, name, value)

    def to_fact(self) -> Fact:
        return Fact.model_validate(
            {name: getattr(self, name) for name in Fact.model_fields}
        )
