from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import app.main  # noqa: F401  (imports every module that defines a table)
from app.database import Base
from app.facts import (
    ExtractedFact,
    Fact,
    FactCorrection,
    FactKind,
    FactStatus,
    FactValues,
    Unit,
)
from app.tables import Document, DocumentStatus, ExtractionRunRow, FactRow, Patient
from app.users import Role, User

METFORMIN = ExtractedFact(
    kind=FactKind.medication,
    name="metformin",
    dose=500,
    dose_unit_text="mg",
    frequency="BID",
    quote="Metformin 500 mg BID",
    page=1,
    confidence=0.9,
)


@pytest.fixture
def session(db: Session) -> Iterator[Session]:
    """Holds user 1 (the uploader), patients 1 and 2, document 1 of patient 1, and its
    run 1. `db` in conftest.py is the empty SQLite database."""
    with db as session:
        session.add_all(
            [
                User(
                    id=1,
                    email="nokafor@clinic.example",
                    full_name="Nkem Okafor",
                    role=Role.nurse,
                    password_hash="h",
                ),
                Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
                Patient(id=2, mrn="SYN-00413", full_name="Ana Lima"),
            ]
        )
        session.flush()
        session.add(
            Document(
                id=1,
                patient_id=1,
                filename="rx.pdf",
                mime_type="application/pdf",
                storage_path="1/rx.pdf",
                uploaded_by=1,
            )
        )
        session.flush()
        session.add(
            ExtractionRunRow(
                id=1, document_id=1, model_name="gemini-3.5-flash-lite", prompt_version="v1"
            )
        )
        session.commit()
        yield session


def test_facts_table_has_one_column_per_fact_field() -> None:
    # The rule from app/facts.py: top-level fields are columns, nested models JSONB.
    assert set(FactRow.__table__.columns.keys()) == set(Fact.model_fields)


def test_new_fact_gets_its_id_from_the_database_and_survives_a_round_trip(
    session: Session,
) -> None:
    fact = Fact(
        run_id=1,
        document_id=1,
        patient_id=1,
        status=FactStatus.corrected,
        dose_unit=Unit.mg,
        extracted=METFORMIN,
        correction=FactCorrection(
            values=FactValues(kind=FactKind.medication, name="metformin", dose=850),
            corrected_by=7,
            corrected_at=datetime(2026, 11, 24, tzinfo=UTC),
        ),
    )
    row = FactRow.from_fact(fact)
    session.add(row)
    session.commit()

    stored = session.get(FactRow, row.id)
    assert stored is not None
    assert stored.to_fact() == fact.model_copy(update={"id": row.id})
    assert session.get(Document, 1).status is DocumentStatus.queued  # type: ignore[union-attr]


@pytest.mark.parametrize(
    "wrong",
    [{"patient_id": 2}, {"document_id": 2}],
    ids=["patient is not the document's", "run did not read the document"],
)
def test_fact_must_match_its_document_and_run(
    session: Session, wrong: dict[str, int]
) -> None:
    if "document_id" in wrong:
        session.add(
            Document(
                id=2,
                patient_id=1,
                filename="lab.pdf",
                mime_type="application/pdf",
                storage_path="1/lab.pdf",
                uploaded_by=1,
            )
        )
        session.commit()
    fact = Fact(run_id=1, document_id=1, patient_id=1, extracted=METFORMIN)

    session.add(FactRow.from_fact(fact.model_copy(update=wrong)))
    with pytest.raises(IntegrityError):
        session.commit()


def test_update_from_writes_a_changed_fact_back_to_its_row(session: Session) -> None:
    row = FactRow.from_fact(Fact(run_id=1, document_id=1, patient_id=1, extracted=METFORMIN))
    session.add(row)
    session.commit()
    changed = row.to_fact().model_copy(
        update={
            "status": FactStatus.corrected,
            "dose_unit": Unit.mg,
            "correction": FactCorrection(
                values=FactValues(kind=FactKind.medication, name="metformin", dose=850),
                corrected_by=1,
                corrected_at=datetime(2026, 11, 28, tzinfo=UTC),
            ),
            # The fact's place is not the caller's to change.
            "patient_id": 2,
        }
    )

    row.update_from(changed)
    session.commit()

    stored = session.get(FactRow, row.id)
    assert stored is not None
    assert stored.to_fact() == changed.model_copy(update={"patient_id": 1})


def test_every_id_column_points_at_a_real_row() -> None:
    """One check for every table, so a new table needs no test of its own for this."""
    loose = {
        # What it points at depends on the action, so no one table can hold it.
        "audit_log.target_id",
        # The newest document when the summary was written: a marker to compare with.
        "summaries.last_document_id",
    }
    columns = [c for table in Base.metadata.sorted_tables for c in table.columns
               if c.name.endswith(("_id", "_by"))]

    assert {str(c) for c in columns if not c.foreign_keys} == loose


def test_a_sign_in_token_and_the_names_people_are_found_by_are_unique() -> None:
    unique = {str(c) for table in Base.metadata.sorted_tables for c in table.columns if c.unique}

    # users.patient_id: a patient has at most one portal account.
    assert unique == {"patients.mrn", "users.email", "user_sessions.token_hash",
                      "users.patient_id"}


@pytest.mark.parametrize(
    ("role", "patient_id"),
    [(Role.patient, None), (Role.nurse, 1)],
    ids=["patient without patient_id", "nurse with patient_id"],
)
def test_the_database_ties_patient_id_to_the_patient_role(
    db: Session, role: Role, patient_id: int | None
) -> None:
    """A portal account reads exactly one patient's record, and staff none
    (`ck_users_patient_role`); one account per patient is the unique test above."""
    db.add(Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"))
    db.flush()
    db.add(User(email="someone@example.org", full_name="Someone", role=role,
                password_hash="h", patient_id=patient_id))

    with pytest.raises(IntegrityError, match="ck_users_patient_role|CHECK"):
        db.commit()
