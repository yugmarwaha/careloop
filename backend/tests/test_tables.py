from collections.abc import Iterator

import pytest
from sqlalchemy.orm import Session

import app.main  # noqa: F401  (imports every module that defines a table)
from app.facts import Fact
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import Role, User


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
                id=1, document_id=1, model_name="gpt-6.1-terra", prompt_version="v1"
            )
        )
        session.commit()
        yield session


def test_facts_table_has_one_column_per_fact_field() -> None:
    # The rule from app/facts.py: top-level fields are columns, nested models JSONB.
    assert set(FactRow.__table__.columns.keys()) == set(Fact.model_fields)
