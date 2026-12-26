from datetime import date

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.fact_review
from app.audit import AuditEntry
from app.fact_review import (
    FactReview,
    ReviewRefused,
    approve,
    correct,
    current_values,
    reject,
    reopen,
)
from app.facts import ExtractedFact, Fact, FactKind, FactStatus, FactValues, Unit
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import Role, User

NURSE, CLINICIAN = 1, 2
METFORMIN = ExtractedFact(
    kind=FactKind.medication, name="metformin", dose=500, dose_unit_text="mg",
    frequency="BID", quote="Metformin 500 mg BID", page=1, confidence=0.9,
)
METFORMIN_VALUES = FactValues(kind=FactKind.medication, name="metformin", dose=500,
                              dose_unit_text="mg", frequency="BID")


@pytest.fixture
def fact(db: Session) -> FactRow:
    """Fact 1, pending, in document 1 of patient 1, which the nurse uploaded, with the
    columns that code derives already filled in."""
    db.add_all(
        [
            Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes"),
            User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                 role=Role.nurse, password_hash="x"),
            User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
                 role=Role.clinician, password_hash="x"),
        ]
    )
    db.flush()
    db.add(Document(id=1, patient_id=1, filename="discharge.pdf", mime_type="application/pdf",
                    storage_path="1/a.pdf", uploaded_by=NURSE))
    db.flush()
    db.add(ExtractionRunRow(id=1, document_id=1, model_name="m", prompt_version="v1"))
    db.flush()
    row = FactRow.from_fact(Fact(id=1, run_id=1, document_id=1, patient_id=1,
                                 times_per_day=2, dose_unit=Unit.mg,
                                 normalized_name="metformin", drug_class="biguanides",
                                 extracted=METFORMIN))
    db.add(row)
    db.commit()
    return row


@pytest.fixture
def clinician(db: Session, fact: FactRow) -> User:
    user = db.get(User, CLINICIAN)
    assert user is not None
    return user


def audit_entries(db: Session) -> list[AuditEntry]:
    return list(db.scalars(select(AuditEntry).order_by(AuditEntry.id)))


def unverified(db: Session, fact: FactRow) -> FactRow:
    fact.status = FactStatus.unverified
    fact.problems = ["The quote was not found on page 1."]
    db.commit()
    return fact


def test_going_back_to_values_that_failed_a_check_needs_an_acknowledgement_too(
    db: Session, fact: FactRow, clinician: User
) -> None:
    # Rejected or corrected, the AI's values still failed their check.
    unverified(db, fact)
    reject(db, clinician, fact)

    with pytest.raises(ReviewRefused, match="Unverified"):
        approve(db, clinician, fact)
    assert approve(db, clinician, fact, acknowledge_unverified=True).status is FactStatus.approved


def test_a_wrong_correction_is_refused_and_changes_nothing(
    db: Session, fact: FactRow, clinician: User,
) -> None:
    cases: list[tuple[dict[str, object], str]] = [
        ({"kind": FactKind.allergy, "dose": None, "dose_unit_text": None,
          "frequency": None, "route": None}, r"cannot change what kind of fact this is \(medication to allergy\)"),
        ({"dose": -5}, "The dose must be a positive number."),
        ({"name": " "}, "The name is empty."),
        ({"fact_date": date(2999, 1, 1)}, "is in the future"),
        ({}, "The correction changes nothing."),
    ]
    for change, message in cases:
        with pytest.raises(ReviewRefused, match=message) as refused:
            correct(db, clinician, fact, METFORMIN_VALUES.model_copy(update=change),
                    today=date(2026, 11, 28))

        assert not refused.value.conflict
        assert fact.to_fact().status is FactStatus.pending
        assert db.get(FactReview, fact.id) is None
        assert audit_entries(db) == []


def test_reopen_drops_a_correction_and_keeps_it_in_the_audit_log(
    db: Session, fact: FactRow, clinician: User
) -> None:
    correct(db, clinician, fact, METFORMIN_VALUES.model_copy(update={"dose": 850}))

    reopened = reopen(db, clinician, fact)

    assert reopened.status is FactStatus.pending
    assert reopened.correction is None
    assert current_values(reopened) == METFORMIN_VALUES
    db.refresh(fact)
    assert fact.dose_unit is Unit.mg and fact.times_per_day == 2
    details = audit_entries(db)[-1].details
    assert details is not None
    assert details["undone"]["correction"]["dose"] == 850
    assert (details["before"]["dose"], details["after"]["dose"]) == (850, 500)


def test_a_review_is_saved_when_the_queue_is_down(
    db: Session, fact: FactRow, clinician: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(patient_id: int) -> None:
        raise RedisConnectionError("Redis is down")

    monkeypatch.setattr(app.fact_review, "enqueue_normalization", down)

    corrected = correct(db, clinician, fact,
                        METFORMIN_VALUES.model_copy(update={"name": "Glucophage"}))

    db.expire_all()
    assert db.get_one(FactRow, fact.id).status is FactStatus.corrected
    assert corrected.normalized_name is None
