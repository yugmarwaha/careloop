from datetime import date
from typing import Any

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.fact_review
from app.audit import AuditAction, AuditEntry
from app.conflicts import Conflict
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
from app.normalization import PROMPT_VERSION as NORMALIZE_VERSION
from app.normalization import DrugAlias, DrugClass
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


# --- the table ----------------------------------------------------------------------


# --- reviewing ----------------------------------------------------------------------


@pytest.fixture
def clinician(db: Session, fact: FactRow) -> User:
    user = db.get(User, CLINICIAN)
    assert user is not None
    return user


def audit_entries(db: Session) -> list[AuditEntry]:
    return list(db.scalars(select(AuditEntry).order_by(AuditEntry.id)))


def test_approve_saves_the_decision_its_reviewer_and_an_audit_entry(
    db: Session, fact: FactRow, clinician: User
) -> None:
    approved = approve(db, clinician, fact, note="  matches the discharge letter ")

    assert approved.status is FactStatus.approved
    assert approved.extracted == METFORMIN
    review = db.get(FactReview, fact.id)
    assert review is not None
    assert (review.reviewed_by, review.note) == (CLINICIAN, "matches the discharge letter")
    [entry] = audit_entries(db)
    assert (entry.action, entry.target_id, entry.patient_id) == (
        AuditAction.fact_approved, fact.id, 1,
    )
    assert entry.details == {"from": "pending", "note": "matches the discharge letter"}


def test_repeating_a_decision_is_refused_and_recorded_once(
    db: Session, fact: FactRow, clinician: User
) -> None:
    approve(db, clinician, fact)

    with pytest.raises(ReviewRefused, match="already approved") as refused:
        approve(db, clinician, fact)
    assert refused.value.conflict
    assert len(audit_entries(db)) == 1


def test_an_unverified_fact_can_be_reviewed(
    db: Session, fact: FactRow, clinician: User
) -> None:
    fact.status = FactStatus.unverified
    db.commit()

    assert reject(db, clinician, fact).status is FactStatus.rejected
    assert audit_entries(db)[0].details == {"from": "unverified", "note": None}


def unverified(db: Session, fact: FactRow) -> FactRow:
    fact.status = FactStatus.unverified
    fact.problems = ["The quote was not found on page 1."]
    db.commit()
    return fact


def test_approving_an_unverified_fact_needs_an_acknowledgement(
    db: Session, fact: FactRow, clinician: User
) -> None:
    unverified(db, fact)

    with pytest.raises(ReviewRefused, match="The quote was not found on page 1") as refused:
        approve(db, clinician, fact)

    assert not refused.value.conflict  # 422: the request lacks the acknowledgement
    db.refresh(fact)
    assert fact.status is FactStatus.unverified
    assert audit_entries(db) == []


def test_an_acknowledged_approval_records_the_acknowledgement_and_why(
    db: Session, fact: FactRow, clinician: User
) -> None:
    unverified(db, fact)

    approved = approve(db, clinician, fact, note="on the scan", acknowledge_unverified=True)

    assert approved.status is FactStatus.approved
    assert audit_entries(db)[0].details == {
        "from": "unverified", "note": "on the scan", "acknowledged_unverified": True,
        "problems": ["The quote was not found on page 1."],
    }


def test_going_back_to_values_that_failed_a_check_needs_an_acknowledgement_too(
    db: Session, fact: FactRow, clinician: User
) -> None:
    # Rejected or corrected, the AI's values still failed their check.
    unverified(db, fact)
    reject(db, clinician, fact)

    with pytest.raises(ReviewRefused, match="Unverified"):
        approve(db, clinician, fact)
    assert approve(db, clinician, fact, acknowledge_unverified=True).status is FactStatus.approved


def test_correct_keeps_models_values_beside_the_clinicians(
    db: Session, fact: FactRow, clinician: User
) -> None:
    values = METFORMIN_VALUES.model_copy(update={"dose": 850})

    corrected = correct(db, clinician, fact, values, note="confirmed with patient")

    assert corrected.status is FactStatus.corrected
    assert corrected.extracted == METFORMIN
    assert corrected.correction is not None
    assert corrected.correction.values == values
    assert corrected.correction.note == "confirmed with patient"
    assert corrected.correction.corrected_by == CLINICIAN
    assert corrected.current() == values
    [entry] = audit_entries(db)
    assert entry.action is AuditAction.fact_corrected
    assert entry.details is not None
    assert entry.details["before"]["dose"] == 500
    assert entry.details["after"]["dose"] == 850
    assert entry.details["note"] == "confirmed with patient"


def test_a_correction_leaves_no_derived_value_from_the_old_values(
    db: Session, fact: FactRow, clinician: User
) -> None:
    same_name = METFORMIN_VALUES.model_copy(update={"dose": 50, "dose_unit_text": "mcg"})
    kept = correct(db, clinician, fact, same_name)
    assert kept.dose_unit is Unit.mcg
    assert (kept.times_per_day, kept.normalized_name, kept.drug_class) == (
        2, "metformin", "biguanides",
    )

    renamed = METFORMIN_VALUES.model_copy(update={"name": "metoprolol", "frequency": "daily"})
    changed = correct(db, clinician, fact, renamed)
    # The frequency is parsed again from the new values; an uncached name has no
    # generic name until normalization answers, never the old name's.
    assert (changed.times_per_day, changed.normalized_name, changed.drug_class) == (
        1, None, None,
    )


def test_approving_a_corrected_fact_goes_back_to_models_values(
    db: Session, fact: FactRow, clinician: User
) -> None:
    correct(db, clinician, fact,
            METFORMIN_VALUES.model_copy(update={"dose": 50, "dose_unit_text": "mcg"}))

    approved = approve(db, clinician, fact)

    assert approved.correction is None
    assert current_values(approved) == METFORMIN_VALUES
    assert approved.dose_unit is Unit.mg
    last = audit_entries(db)[-1]
    assert last.details is not None
    assert (last.details["from"], last.details["after"]["dose"]) == ("corrected", 500)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"kind": FactKind.allergy, "dose": None, "dose_unit_text": None,
          "frequency": None, "route": None}, r"cannot change what kind of fact this is \(medication to allergy\)"),
        ({"dose": -5}, "The dose must be a positive number."),
        ({"name": " "}, "The name is empty."),
        ({"fact_date": date(2999, 1, 1)}, "is in the future"),
        ({}, "The correction changes nothing."),
    ],
    ids=["another kind", "negative dose", "blank name", "future date", "no change"],
)
def test_a_wrong_correction_is_refused_and_changes_nothing(
    db: Session, fact: FactRow, clinician: User, change: dict[str, object], message: str
) -> None:
    with pytest.raises(ReviewRefused, match=message) as refused:
        correct(db, clinician, fact, METFORMIN_VALUES.model_copy(update=change),
                today=date(2026, 11, 28))

    assert not refused.value.conflict
    assert fact.to_fact().status is FactStatus.pending
    assert db.get(FactReview, fact.id) is None
    assert audit_entries(db) == []


def test_a_new_decision_replaces_the_review_row(
    db: Session, fact: FactRow, clinician: User
) -> None:
    other = User(id=3, email="jdoe@clinic.example", full_name="J. Doe",
                 role=Role.clinician, password_hash="x")
    db.add(other)
    db.commit()

    reject(db, clinician, fact, note="duplicate")
    approve(db, other, fact)

    reviews = db.scalars(select(FactReview)).all()
    assert [(r.reviewed_by, r.note) for r in reviews] == [(3, None)]
    assert [e.action for e in audit_entries(db)] == [
        AuditAction.fact_rejected, AuditAction.fact_approved,
    ]


# --- undo ---------------------------------------------------------------------------


def test_reopen_undoes_an_approval_and_records_what_it_undid(
    db: Session, fact: FactRow, clinician: User
) -> None:
    approve(db, clinician, fact, note="matches the letter")
    review = db.get(FactReview, fact.id)
    assert review is not None
    approved_at = review.reviewed_at.isoformat()

    reopened = reopen(db, clinician, fact)

    assert reopened.status is FactStatus.pending
    assert db.get(FactReview, fact.id) is None  # a waiting fact has no review
    entry = audit_entries(db)[-1]
    assert (entry.action, entry.target_id, entry.patient_id) == (
        AuditAction.fact_reopened, fact.id, 1,
    )
    assert entry.details == {
        "from": "approved", "note": None,
        "undone": {"status": "approved", "note": "matches the letter",
                   "reviewed_by": CLINICIAN, "reviewed_at": approved_at},
    }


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


def test_reopen_returns_a_fact_whose_checks_failed_to_unverified(
    db: Session, fact: FactRow, clinician: User
) -> None:
    unverified(db, fact)
    reject(db, clinician, fact)

    reopened = reopen(db, clinician, fact)

    # An undo never hides a failed check: approving it still takes the confirmation.
    assert reopened.status is FactStatus.unverified
    with pytest.raises(ReviewRefused, match="Unverified"):
        approve(db, clinician, fact)


@pytest.mark.parametrize("waiting", [FactStatus.pending, FactStatus.unverified])
def test_reopening_a_waiting_fact_is_refused_and_records_nothing(
    db: Session, fact: FactRow, clinician: User, waiting: FactStatus
) -> None:
    fact.status = waiting
    db.commit()

    with pytest.raises(ReviewRefused, match="already waiting for review") as refused:
        reopen(db, clinician, fact)
    assert refused.value.conflict
    assert audit_entries(db) == []


def test_reopening_a_rejection_brings_back_the_facts_conflicts(
    db: Session, fact: FactRow, clinician: User
) -> None:
    second = second_document_fact(db, dose=1000)
    approve(db, clinician, fact)
    reject(db, clinician, second)
    assert open_conflicts(db) == []

    reopen(db, clinician, second)

    assert [c[0] for c in open_conflicts(db)] == ["C1"]


# --- generic names and conflicts --------------------------------------------------------


def second_document_fact(db: Session, **values: Any) -> FactRow:
    """Fact 2: metformin in document 2 of patient 1, normalized like fact 1."""
    db.add(Document(id=2, patient_id=1, filename="prescription.pdf",
                    mime_type="application/pdf", storage_path="1/b.pdf", uploaded_by=NURSE))
    db.flush()
    db.add(ExtractionRunRow(id=2, document_id=2, model_name="m", prompt_version="v1"))
    db.flush()
    row = FactRow.from_fact(Fact(
        id=2, run_id=2, document_id=2, patient_id=1, times_per_day=2, dose_unit=Unit.mg,
        normalized_name="metformin", drug_class="other",
        extracted=METFORMIN.model_copy(update=values)))
    db.add(row)
    db.commit()
    return row


def open_conflicts(db: Session) -> list[tuple[str, int, int | None, list[str]]]:
    return [(c.rule.value, c.fact_a_id, c.fact_b_id, c.reasons)
            for c in db.scalars(select(Conflict).order_by(Conflict.id))]


def test_a_review_brings_the_patients_conflicts_up_to_date(
    db: Session, fact: FactRow, clinician: User
) -> None:
    second_document_fact(db, dose=1000)

    approve(db, clinician, fact)

    assert open_conflicts(db) == [("C1", 1, 2, [
        "Dose: 500 mg in discharge.pdf, 1000 mg in prescription.pdf."])]


def test_a_correction_that_settles_the_difference_removes_the_conflict(
    db: Session, fact: FactRow, clinician: User
) -> None:
    second = second_document_fact(db, dose=1000)
    approve(db, clinician, fact)

    correct(db, clinician, second, METFORMIN_VALUES)

    assert open_conflicts(db) == []


def test_a_corrected_name_takes_its_generic_name_from_the_cache(
    db: Session, fact: FactRow, clinician: User, normalization_jobs: list[int]
) -> None:
    db.add(DrugAlias(name="glucophage", generic_name="metformin", drug_class=DrugClass.other,
                     model_name="test-model", prompt_version=NORMALIZE_VERSION))
    db.commit()

    corrected = correct(db, clinician, fact,
                        METFORMIN_VALUES.model_copy(update={"name": "Glucophage"}))

    assert (corrected.normalized_name, corrected.drug_class) == ("metformin", "other")
    assert normalization_jobs == []


def test_an_uncached_name_queues_normalization_after_the_commit(
    db: Session, fact: FactRow, clinician: User, normalization_jobs: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    open_when_queued: list[bool] = []

    def queue(patient_id: int) -> None:
        open_when_queued.append(db.in_transaction())  # False once the review committed
        normalization_jobs.append(patient_id)

    monkeypatch.setattr(app.fact_review, "enqueue_normalization", queue)

    correct(db, clinician, fact, METFORMIN_VALUES.model_copy(update={"name": "Glucophage"}))

    assert normalization_jobs == [1]
    assert open_when_queued == [False]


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
