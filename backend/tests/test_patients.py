from datetime import date

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import AuditEntry
from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.facts import ExtractedFact, Fact, FactKind, FactStatus
from app.patients import (
    PatientRefused,
    age_on,
    create_patient,
    get_patient,
    list_patients,
)
from app.summary import Summary, SummaryStatus
from app.tables import Document, DocumentStatus, ExtractionRunRow, FactRow, Patient
from app.users import PatientAssignment, Role, User

TODAY = date(2026, 11, 30)


@pytest.fixture
def nurse(db: Session) -> User:
    user = User(email="nokafor@clinic.example", full_name="Nkem Okafor", role=Role.nurse,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


@pytest.fixture
def clinician(db: Session) -> User:
    user = User(email="pnair@clinic.example", full_name="Priya Nair", role=Role.clinician,
                password_hash="x")
    db.add(user)
    db.commit()
    return user


def count(db: Session, table: type) -> int:
    return db.scalar(select(func.count()).select_from(table)) or 0


def add_facts(db: Session, patient: Patient, *statuses: FactStatus) -> list[int]:
    """One document for `patient` with one fact in each of `statuses`; their ids."""
    uploader = db.scalars(select(User.id)).first()
    document = Document(patient_id=patient.id, filename="labs.pdf", mime_type="application/pdf",
                        storage_path=f"{patient.id}/labs.pdf", uploaded_by=uploader)
    db.add(document)
    db.flush()
    run = ExtractionRunRow(document_id=document.id, model_name="m", prompt_version="v1")
    db.add(run)
    db.flush()
    rows = [
        FactRow.from_fact(Fact(
            run_id=run.id, document_id=document.id, patient_id=patient.id, status=status,
            extracted=ExtractedFact(kind=FactKind.diagnosis, name="gout", quote="gout",
                                    page=1, confidence=0.9),
        ))
        for status in statuses
    ]
    db.add_all(rows)
    db.commit()
    return [row.id for row in rows]


def add_conflict(db: Session, patient: Patient, fact_a: int, fact_b: int | None = None,
                 status: ConflictStatus = ConflictStatus.open) -> None:
    rule = ConflictRule.c4 if fact_b is None else ConflictRule.c1
    db.add(Conflict(patient_id=patient.id, rule=rule, fact_a_id=fact_a, fact_b_id=fact_b,
                    status=status))
    db.commit()


# --- age -------------------------------------------------------------------------


def test_age_counts_whole_years_and_turns_on_the_birthday() -> None:
    assert age_on(date(1968, 12, 1), TODAY) == 57
    assert age_on(date(1968, 11, 30), TODAY) == 58
    assert age_on(date(1968, 1, 1), TODAY) == 58


def test_age_is_none_without_a_date_of_birth() -> None:
    assert age_on(None, TODAY) is None


def test_a_29_february_birthday_counts_from_1_march_in_other_years() -> None:
    born = date(2000, 2, 29)
    assert age_on(born, date(2025, 2, 28)) == 24
    assert age_on(born, date(2025, 3, 1)) == 25
    assert age_on(born, date(2024, 2, 29)) == 24


# --- create ----------------------------------------------------------------------


def test_create_saves_the_patient_with_the_mrn_uppercase(db: Session, nurse: User) -> None:
    patient = create_patient(db, nurse, mrn="  syn-00412 ", full_name=" Daniel Reyes ",
                             date_of_birth=date(1968, 3, 2), sex="male")
    db.expire_all()
    saved = db.get(Patient, patient.id)
    assert saved is not None
    assert (saved.mrn, saved.full_name, saved.date_of_birth, saved.sex) == (
        "SYN-00412", "Daniel Reyes", date(1968, 3, 2), "male")


def test_a_taken_mrn_in_any_case_is_refused_and_saves_nothing(
    db: Session, nurse: User, clinician: User
) -> None:
    first = create_patient(db, nurse, mrn="SYN-00412", full_name="Daniel Reyes")
    with pytest.raises(PatientRefused) as refused:
        create_patient(db, clinician, mrn=" syn-00412", full_name="Someone Else")
    # The message names the MRN only, never the patient who has it.
    assert str(refused.value) == "The MRN SYN-00412 is already in use."
    assert count(db, Patient) == 1
    assert count(db, PatientAssignment) == 1
    assert count(db, AuditEntry) == 1
    assert db.get(PatientAssignment, (clinician.id, first.id)) is None


def test_the_unique_constraint_refuses_an_mrn_saved_by_another_session(
    db: Session, nurse: User, clinician: User
) -> None:
    """Two creates at once: the other one commits first. There is no lookup to slip
    past, so this one fails at the constraint the same way, not with a 500."""
    with Session(db.get_bind()) as other:
        other_nurse = other.get(User, nurse.id)
        assert other_nurse is not None
        create_patient(other, other_nurse, mrn="SYN-00412", full_name="Daniel Reyes")
    with pytest.raises(PatientRefused):
        create_patient(db, clinician, mrn="SYN-00412", full_name="Someone Else")
    assert count(db, Patient) == 1


def test_the_session_still_works_after_a_refusal(db: Session, nurse: User) -> None:
    create_patient(db, nurse, mrn="SYN-00412", full_name="Daniel Reyes")
    with pytest.raises(PatientRefused):
        create_patient(db, nurse, mrn="SYN-00412", full_name="Daniel Reyes")
    create_patient(db, nurse, mrn="SYN-00413", full_name="Aisha Mensah")
    assert count(db, Patient) == 2


# --- list and get ----------------------------------------------------------------


def test_the_list_holds_only_the_users_patients_by_name(
    db: Session, nurse: User, clinician: User
) -> None:
    create_patient(db, nurse, mrn="SYN-00002", full_name="Tomás Lindqvist")
    create_patient(db, nurse, mrn="SYN-00001", full_name="Aisha Mensah")
    create_patient(db, clinician, mrn="SYN-00003", full_name="Mei Chen")
    assert [p.full_name for p in list_patients(db, nurse)] == ["Aisha Mensah", "Tomás Lindqvist"]
    assert [p.full_name for p in list_patients(db, clinician)] == ["Mei Chen"]


def test_waiting_count_is_the_patients_pending_and_unverified_facts(
    db: Session, nurse: User, clinician: User
) -> None:
    mine = create_patient(db, nurse, mrn="SYN-00001", full_name="Aisha Mensah")
    other = create_patient(db, clinician, mrn="SYN-00002", full_name="Mei Chen")
    add_facts(db, mine, FactStatus.pending, FactStatus.pending, FactStatus.unverified,
              FactStatus.approved, FactStatus.corrected, FactStatus.rejected)
    add_facts(db, other, FactStatus.pending)
    [row] = list_patients(db, nurse)
    assert row.waiting_count == 3
    [row] = list_patients(db, clinician)
    assert row.waiting_count == 1


def test_open_conflict_count_is_the_patients_open_conflicts_only(
    db: Session, nurse: User, clinician: User
) -> None:
    mine = create_patient(db, nurse, mrn="SYN-00001", full_name="Aisha Mensah")
    other = create_patient(db, clinician, mrn="SYN-00002", full_name="Mei Chen")
    a, b, c = add_facts(db, mine, FactStatus.pending, FactStatus.pending, FactStatus.pending)
    add_conflict(db, mine, a, b)
    add_conflict(db, mine, a)
    add_conflict(db, mine, b, status=ConflictStatus.resolved)
    add_conflict(db, mine, c, status=ConflictStatus.dismissed)
    [d] = add_facts(db, other, FactStatus.pending)
    add_conflict(db, other, d)

    [row] = list_patients(db, nurse)
    assert row.open_conflict_count == 2
    [row] = list_patients(db, clinician)
    assert row.open_conflict_count == 1


def add_documents(db: Session, patient: Patient, *statuses: DocumentStatus) -> None:
    uploader = db.scalars(select(User.id)).first()
    db.add_all([
        Document(patient_id=patient.id, filename=f"doc{n}.pdf", mime_type="application/pdf",
                 storage_path=f"{patient.id}/doc{n}.pdf", uploaded_by=uploader, status=status)
        for n, status in enumerate(statuses)
    ])
    db.commit()


def test_document_counts_are_the_patients_failed_and_unfinished_documents(
    db: Session, nurse: User, clinician: User
) -> None:
    mine = create_patient(db, nurse, mrn="SYN-00001", full_name="Aisha Mensah")
    other = create_patient(db, clinician, mrn="SYN-00002", full_name="Mei Chen")
    add_documents(db, mine, DocumentStatus.failed, DocumentStatus.failed,
                  DocumentStatus.queued, DocumentStatus.reading, DocumentStatus.done)
    add_documents(db, other, DocumentStatus.failed)

    [row] = list_patients(db, nurse)
    assert (row.failed_document_count, row.reading_document_count) == (2, 2)
    [row] = list_patients(db, clinician)
    assert (row.failed_document_count, row.reading_document_count) == (1, 0)


def test_each_row_has_its_own_patients_summary_status(
    db: Session, nurse: User
) -> None:
    writing = create_patient(db, nurse, mrn="SYN-00001", full_name="Aisha Mensah")
    create_patient(db, nurse, mrn="SYN-00002", full_name="Mei Chen")
    db.add(Summary(patient_id=writing.id, requested_by=nurse.id,
                   status=SummaryStatus.generating))
    db.commit()

    rows = list_patients(db, nurse)
    assert [(r.full_name, r.summary_status) for r in rows] == [
        ("Aisha Mensah", "generating"), ("Mei Chen", "none"),
    ]


def test_get_answers_the_same_fields_as_a_list_row(db: Session, nurse: User) -> None:
    patient = create_patient(db, nurse, mrn="SYN-00412", full_name="Daniel Reyes",
                             date_of_birth=date(1968, 3, 2), sex="male")
    add_facts(db, patient, FactStatus.unverified)
    one = get_patient(db, patient.id, today=TODAY)
    assert one is not None
    assert one.model_dump() == {
        "id": patient.id, "mrn": "SYN-00412", "full_name": "Daniel Reyes",
        "date_of_birth": date(1968, 3, 2), "age": 58, "sex": "male", "waiting_count": 1,
        "open_conflict_count": 0, "open_concern_count": 0, "failed_document_count": 0, "reading_document_count": 1,
        "summary_status": "none",
    }
    assert list_patients(db, nurse, today=TODAY) == [one]


