import json
from collections import defaultdict
from datetime import UTC, date, datetime
from itertools import count
from typing import Any

import pytest
from sqlalchemy import Select, delete, event, select, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import ORMExecuteState, Session

from app.config import REPO_ROOT
from app.conflicts import (
    Conflict,
    ConflictRule,
    ConflictStatus,
    RuleFact,
    detect_conflicts,
    find_conflicts,
)
from app.fact_review import _visible_fact
from app.facts import (
    ExtractedFact,
    Fact,
    FactCorrection,
    FactKind,
    FactStatus,
    FactValues,
)
from app.model_client import FakeBackend, ModelClient
from app.normalization import normalize_patient
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import PatientAssignment, Role, User

NURSE, CLINICIAN = 1, 2


@pytest.fixture
def facts(db: Session) -> None:
    """Facts 1, 2 and 3 of patient 1, and fact 4 of patient 2, one document each."""
    db.add(User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                role=Role.nurse, password_hash="x"))
    db.add_all([Patient(id=1, mrn="SYN-00001", full_name="Ana Diaz"),
                Patient(id=2, mrn="SYN-00002", full_name="Ben Cole")])
    db.flush()
    db.add_all([Document(id=n, patient_id=n, filename="prescription.pdf",
                         mime_type="application/pdf", storage_path=f"{n}/a.pdf",
                         uploaded_by=NURSE) for n in (1, 2)])
    db.flush()
    db.add_all([ExtractionRunRow(id=n, document_id=n, model_name="m", prompt_version="v1")
                for n in (1, 2)])
    db.flush()
    for fact_id, patient in ((1, 1), (2, 1), (3, 1), (4, 2)):
        db.add(FactRow.from_fact(Fact(
            id=fact_id, run_id=patient, document_id=patient, patient_id=patient,
            extracted=ExtractedFact(kind=FactKind.medication, name="metformin",
                                    quote="metformin", page=1, confidence=0.9),
        )))
    db.commit()


def conflict(rule: ConflictRule, a: int, b: int | None = None, patient: int = 1) -> Conflict:
    return Conflict(patient_id=patient, rule=rule, fact_a_id=a, fact_b_id=b,
                    reasons=["Dose: 500 mg in discharge_summary.pdf, 1000 mg in prescription.pdf"])


def test_a_pair_is_stored_smaller_id_first(db: Session, facts: None) -> None:
    db.add(conflict(ConflictRule.c1, 2, 1))
    with pytest.raises(IntegrityError):
        db.commit()


def test_a_pair_is_stored_once_per_rule(db: Session, facts: None) -> None:
    db.add_all([conflict(ConflictRule.c1, 1, 2), conflict(ConflictRule.c3, 1, 2)])
    db.commit()

    db.add(conflict(ConflictRule.c1, 1, 2))
    with pytest.raises(IntegrityError):
        db.commit()


def test_a_single_fact_conflict_is_stored_once(db: Session, facts: None) -> None:
    # The partial unique index, since a plain UNIQUE lets nulls repeat.
    db.add(conflict(ConflictRule.c4, 1))
    db.commit()

    db.add(conflict(ConflictRule.c4, 1))
    with pytest.raises(IntegrityError):
        db.commit()


@pytest.mark.parametrize(("a", "b"), [(1, 4), (4, None)])
def test_a_conflict_cannot_hold_another_patients_fact(
    db: Session, facts: None, a: int, b: int | None
) -> None:
    db.add(conflict(ConflictRule.c1 if b else ConflictRule.c4, a, b, patient=1))
    with pytest.raises(IntegrityError):
        db.commit()


@pytest.mark.parametrize("deleted", [1, 2])
def test_a_conflict_is_deleted_with_either_of_its_facts(
    db: Session, facts: None, deleted: int
) -> None:
    db.add_all([conflict(ConflictRule.c1, 1, 2), conflict(ConflictRule.c4, 3)])
    db.commit()

    db.execute(delete(FactRow).where(FactRow.id == deleted))
    db.commit()

    assert [(c.fact_a_id, c.fact_b_id) for c in db.scalars(select(Conflict))] == [(3, None)]


# --- the rules ----------------------------------------------------------------------

SEP_2, OCT_9 = date(2026, 9, 2), date(2026, 10, 9)
_ids = count(1)


def fact(kind: FactKind, name: str, document: str = "discharge_summary.pdf",
         dated: date = SEP_2, generic: str | None = None, drug_class: str | None = None,
         **values: Any) -> RuleFact:
    """A fact for the rules. Each document name is its own document."""
    return RuleFact(
        id=next(_ids), values=FactValues(kind=kind, name=name, **values),
        document_id=hash(document), document_name=document, document_date=dated,
        normalized_name=generic, drug_class=drug_class,
    )


def drug(name: str, document: str = "discharge_summary.pdf", dated: date = SEP_2,
         generic: str | None = None, drug_class: str | None = None, **values: Any) -> RuleFact:
    full = {"dose": 500, "dose_unit_text": "mg", "frequency": "BID", "route": "by mouth",
            "active": True, **values}
    return fact(FactKind.medication, name, document, dated, generic, drug_class, **full)


def allergy(name: str, document: str = "discharge_summary.pdf", generic: str | None = None,
            drug_class: str | None = None) -> RuleFact:
    return fact(FactKind.allergy, name, document, generic=generic, drug_class=drug_class)


def found(*facts: RuleFact) -> list[tuple[str, int, int | None, tuple[str, ...]]]:
    return [(f.rule.value, f.fact_a_id, f.fact_b_id, f.reasons) for f in find_conflicts(facts)]


def rules(*facts: RuleFact) -> list[str]:
    return [f.rule.value for f in find_conflicts(facts)]


# C1


def test_c1_flags_a_different_dose_in_another_document() -> None:
    a = drug("metformin")
    b = drug("metformin", "prescription.pdf", OCT_9, dose=1000)

    assert found(a, b) == [("C1", a.id, b.id, (
        "Dose: 500 mg in discharge_summary.pdf, 1000 mg in prescription.pdf.",))]


def test_c1_gives_one_reason_per_field_that_differs() -> None:
    # Same amount per day, different instructions (016).
    a = drug("metformin", dose=500, frequency="BID")
    b = drug("metformin", "prescription.pdf", dose=1000, frequency="once daily", route="IV")

    assert found(a, b)[0][3] == (
        "Dose: 500 mg in discharge_summary.pdf, 1000 mg in prescription.pdf.",
        "Frequency: BID in discharge_summary.pdf, once daily in prescription.pdf.",
        "Route: by mouth in discharge_summary.pdf, IV in prescription.pdf.",
    )


@pytest.mark.parametrize("other", [
    {"dose": 0.5, "dose_unit_text": "g"},  # 500 mg
    {"frequency": "twice daily"},  # BID
    {"route": "PO"},  # by mouth
    {"route": "mouth"},
], ids=["grams", "frequency", "PO", "mouth"])
def test_c1_ignores_the_same_value_written_another_way(other: dict[str, Any]) -> None:
    assert rules(drug("metformin"), drug("metformin", "prescription.pdf", **other)) == []


@pytest.mark.parametrize("other", [
    {"dose": None}, {"dose_unit_text": None}, {"dose_unit_text": "tablet", "dose": 1},
    {"dose_unit_text": "mL"}, {"frequency": None}, {"frequency": "as needed"},
    {"route": None},
], ids=["no-dose", "no-unit", "tablet", "mL-vs-mg", "no-frequency", "as-needed", "no-route"])
def test_c1_compares_a_field_only_when_both_facts_have_a_comparable_value(
    other: dict[str, Any]
) -> None:
    a = drug("metformin")
    b = drug("metformin", "prescription.pdf", **other)

    assert "C1" not in rules(a, b)


def test_c1_matches_a_brand_and_its_generic_by_normalized_name() -> None:
    a = drug("Glucophage XR", generic="metformin", dose=500)
    b = drug("metformin", "prescription.pdf", generic="metformin", dose=1000)

    assert rules(a, b) == ["C1"]


def test_c1_compares_names_as_written_when_either_has_no_generic_name() -> None:
    brand = drug("Glucophage XR", generic="metformin")
    assert rules(brand, drug("metformin", "prescription.pdf", dose=1000)) == []
    assert rules(drug("Metformin"), drug("metformin ", "prescription.pdf", dose=1000)) == ["C1"]


def test_c1_needs_two_documents_and_two_active_drugs() -> None:
    assert rules(drug("metformin"), drug("metformin", dose=1000)) == []  # same document
    stopped = drug("metformin", "prescription.pdf", OCT_9, dose=1000, active=False)
    assert "C1" not in rules(drug("metformin"), stopped)


def test_c1_counts_an_unknown_active_as_not_stopped() -> None:
    a = drug("metformin", active=None)
    assert rules(a, drug("metformin", "prescription.pdf", dose=1000)) == ["C1"]


def test_c1_flags_each_pair_of_documents() -> None:
    a, b, c = (drug("metformin", doc, dose=dose) for doc, dose in
               (("a.pdf", 500), ("b.pdf", 1000), ("c.pdf", 1000)))

    assert [(f[1], f[2]) for f in found(a, b, c)] == [(a.id, b.id), (a.id, c.id)]


# C2


def test_c2_flags_an_allergy_and_a_drug_of_the_same_class() -> None:
    a = allergy("Penicillin V", generic="penicillin v", drug_class="penicillins")
    b = drug("amoxicillin", "prescription.pdf", generic="amoxicillin", drug_class="penicillins")

    assert found(a, b) == [("C2", a.id, b.id, (
        ("Allergy to Penicillin V (discharge_summary.pdf); amoxicillin (prescription.pdf) "
        "is also a penicillin."),))]


def test_c2_flags_an_allergy_to_the_drug_itself_in_the_same_document() -> None:
    a = drug("Amoxil", generic="amoxicillin")
    b = allergy("amoxicillin", generic="amoxicillin")

    assert found(a, b)[0][3] == (
        ("Allergy to amoxicillin (discharge_summary.pdf); Amoxil (discharge_summary.pdf) "
        "is the same drug."),)


def test_c2_matches_names_as_written_without_normalization() -> None:
    assert rules(allergy("Lisinopril"), drug("lisinopril")) == ["C2"]


@pytest.mark.parametrize(("allergy_class", "drug_class"), [
    ("other", "other"), (None, None), ("penicillins", None), ("penicillins", "cephalosporins"),
])
def test_c2_never_matches_by_other_unknown_or_another_class(
    allergy_class: str | None, drug_class: str | None
) -> None:
    a = allergy("Grass pollen", generic="grass pollen", drug_class=allergy_class)
    b = drug("amoxicillin", generic="amoxicillin", drug_class=drug_class)

    assert rules(a, b) == []


def test_c2_skips_a_stopped_drug() -> None:
    a = allergy("Penicillin V", drug_class="penicillins")
    b = drug("amoxicillin", drug_class="penicillins", active=False)

    assert rules(a, b) == []


@pytest.mark.parametrize(("drug_class", "named"), [
    ("nsaids", "an NSAID"), ("ace_inhibitors", "an ACE inhibitor"), ("statins", "a statin"),
])
def test_c2_names_the_class_in_plain_words(drug_class: str, named: str) -> None:
    a = allergy("x", generic="x", drug_class=drug_class)
    b = drug("y", generic="y", drug_class=drug_class)

    assert found(a, b)[0][3][0].endswith(f"is also {named}.")


# C3


def test_c3_flags_a_drug_stopped_then_listed_as_active_later() -> None:
    a = drug("lisinopril", active=False)
    b = drug("lisinopril", "prescription.pdf", OCT_9)

    assert found(a, b) == [("C3", a.id, b.id, (
        ("lisinopril was stopped in discharge_summary.pdf (02 Sep 2026) and is listed as "
        "active in prescription.pdf (09 Oct 2026)."),))]


def test_c3_skips_a_drug_stopped_after_it_was_listed() -> None:
    a = drug("lisinopril")
    b = drug("lisinopril", "prescription.pdf", OCT_9, active=False)

    assert rules(a, b) == []


def test_c3_skips_documents_of_the_same_day() -> None:
    a = drug("lisinopril", active=False)
    b = drug("lisinopril", "prescription.pdf", SEP_2)

    assert rules(a, b) == []


def test_c3_does_not_flag_two_stopped_entries() -> None:
    a = drug("lisinopril", active=False)
    b = drug("lisinopril", "prescription.pdf", OCT_9, active=False)

    assert rules(a, b) == []


# C4


def test_c4_names_each_missing_field_of_an_active_medication() -> None:
    a = drug("furosemide", "prescription.pdf", dose=None, dose_unit_text=None)

    assert found(a) == [("C4", a.id, None, (
        "No dose for furosemide in prescription.pdf.",
        "No dose unit for furosemide in prescription.pdf.",
    ))]


def test_c4_skips_a_stopped_medication_and_diagnoses_and_allergies() -> None:
    assert rules(drug("furosemide", dose=None, active=False),
                 fact(FactKind.diagnosis, "Essential hypertension"),
                 allergy("Mold")) == []


@pytest.mark.parametrize(("values", "missing"), [
    ({"value": 5.9}, "unit"),
    ({}, "result"),
])
def test_c4_flags_a_lab_result_without_a_unit_or_any_result(
    values: dict[str, Any], missing: str
) -> None:
    a = fact(FactKind.lab_result, "Potassium", "lab_report.pdf", **values)

    assert found(a)[0][3] == (f"No {missing} for Potassium in lab_report.pdf.",)


@pytest.mark.parametrize("values", [
    {"value": 5.9, "value_unit_text": "mmol/L"}, {"value_text": "positive"},
])
def test_c4_passes_a_lab_result_with_a_unit_or_a_text_result(values: dict[str, Any]) -> None:
    assert rules(fact(FactKind.lab_result, "Potassium", **values)) == []


# The synthetic data


# The generic name and class a correct normalization gives the labelled names that
# need one; every other name is its own generic name, in class `other`.
NORMALIZED = {
    "glucophage xr": ("metformin", "other"),
    "penicillin v": ("penicillin v", "penicillins"),
    "amoxicillin": ("amoxicillin", "penicillins"),
    "lisinopril": ("lisinopril", "ace_inhibitors"),
    "ibuprofen": ("ibuprofen", "nsaids"),
    "naproxen": ("naproxen", "nsaids"),
    "simvastatin": ("simvastatin", "statins"),
}


def labelled_patients() -> dict[str, list[tuple[str, RuleFact]]]:
    """Each synthetic patient's labelled facts, as the rules get them after a correct
    normalization, with each fact's label id."""
    labels = json.loads((REPO_ROOT / "data" / "labels.json").read_text())
    patients: dict[str, list[tuple[str, RuleFact]]] = defaultdict(list)
    for number, document in enumerate(labels["documents"], start=1):
        for label in document["facts"]:
            values = FactValues.model_validate(label)
            generic, drug_class = (None, None)
            if values.kind in (FactKind.medication, FactKind.allergy):
                generic, drug_class = NORMALIZED.get(values.name.lower(),
                                                     (values.name.lower(), "other"))
            patients[document["mrn"]].append((label["id"], RuleFact(
                id=len(patients[document["mrn"]]) + 1, values=values, document_id=number,
                document_name=document["path"].rsplit("/", 1)[1],
                document_date=date.fromisoformat(document["document_date"]),
                normalized_name=generic, drug_class=drug_class,
            )))
    return patients


def test_the_rules_find_exactly_the_conflicts_planted_in_the_synthetic_data() -> None:
    labels = json.loads((REPO_ROOT / "data" / "labels.json").read_text())
    planted = {(c["mrn"], c["rule"], tuple(sorted(c["facts"]))) for c in labels["conflicts"]}

    detected = set()
    for mrn, facts in labelled_patients().items():
        label_of = {f.id: label for label, f in facts}
        for conflict in find_conflicts([f for _, f in facts]):
            ids = (conflict.fact_a_id, conflict.fact_b_id)
            detected.add((mrn, conflict.rule.value,
                          tuple(sorted(label_of[i] for i in ids if i is not None))))

    assert detected == planted  # the decoys (Glucophage XR BID, 0.075 mg) are not flagged


# --- detection ----------------------------------------------------------------------

DISCHARGE, PRESCRIPTION, OTHER_PATIENTS = 11, 12, 13


@pytest.fixture
def chart(db: Session) -> None:
    """Patient 1 with a discharge summary (2 Sep) and a later prescription (9 Oct), and
    patient 2 with one document, each read once."""
    db.add(User(id=NURSE, email="nokafor@clinic.example", full_name="Nkem Okafor",
                role=Role.nurse, password_hash="x"))
    db.add_all([Patient(id=1, mrn="SYN-00001", full_name="Ana Diaz"),
                Patient(id=2, mrn="SYN-00002", full_name="Ben Cole")])
    db.flush()
    for document_id, patient, name, dated in (
        (DISCHARGE, 1, "discharge_summary.pdf", SEP_2),
        (PRESCRIPTION, 1, "prescription.pdf", OCT_9),
        (OTHER_PATIENTS, 2, "prescription.pdf", OCT_9),
    ):
        db.add(Document(id=document_id, patient_id=patient, filename=name,
                        mime_type="application/pdf", storage_path=f"{patient}/{document_id}",
                        uploaded_by=NURSE, document_date=dated))
        db.flush()
        db.add(ExtractionRunRow(id=document_id, document_id=document_id, model_name="m",
                                prompt_version="v1"))
    db.commit()


def stored_fact(db: Session, document_id: int, name: str = "metformin",
                **values: Any) -> FactRow:
    patient = 2 if document_id == OTHER_PATIENTS else 1
    full = {"kind": "medication", "dose": 500, "dose_unit_text": "mg", "frequency": "BID",
            "active": True, **values}
    row = FactRow.from_fact(Fact(
        run_id=document_id, document_id=document_id, patient_id=patient,
        extracted=ExtractedFact(name=name, quote=name, page=1, confidence=0.9, **full),
    ))
    db.add(row)
    db.flush()
    return row


def conflicts(db: Session, patient: int = 1) -> list[tuple[str, int, int | None, str, list[str]]]:
    return [(c.rule.value, c.fact_a_id, c.fact_b_id, c.status.value, c.reasons)
            for c in db.scalars(select(Conflict).where(Conflict.patient_id == patient)
                                .order_by(Conflict.rule, Conflict.fact_a_id))]


def correct(row: FactRow, **values: Any) -> None:
    """A correction, as fact review writes one: the values in use change."""
    fact = row.to_fact()
    fact.correction = FactCorrection(
        values=FactValues.model_validate({**fact.current().model_dump(), **values}),
        corrected_by=NURSE, corrected_at=datetime.now(UTC))
    fact.status = FactStatus.corrected
    row.update_from(fact)


def test_detection_stores_what_the_rules_find_as_open(db: Session, chart: None) -> None:
    a = stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    c = stored_fact(db, PRESCRIPTION, "furosemide", dose=None, dose_unit_text=None)

    detect_conflicts(db, 1)

    assert conflicts(db) == [
        ("C1", a.id, b.id, "open",
         ["Dose: 500 mg in discharge_summary.pdf, 1000 mg in prescription.pdf."]),
        ("C4", c.id, None, "open", ["No dose for furosemide in prescription.pdf.",
                                    "No dose unit for furosemide in prescription.pdf."]),
    ]


def test_running_detection_again_changes_nothing(db: Session, chart: None) -> None:
    stored_fact(db, DISCHARGE)
    stored_fact(db, PRESCRIPTION, dose=1000)
    stored_fact(db, PRESCRIPTION, "furosemide", dose=None)
    detect_conflicts(db, 1)
    first = [(c.id, c.reasons) for c in db.scalars(select(Conflict))]

    detect_conflicts(db, 1)
    detect_conflicts(db, 1)

    assert [(c.id, c.reasons) for c in db.scalars(select(Conflict))] == first


def test_detection_adds_nothing_and_never_commits(db: Session, chart: None) -> None:
    stored_fact(db, DISCHARGE)
    stored_fact(db, PRESCRIPTION, dose=1000)
    db.commit()

    detect_conflicts(db, 1)
    db.rollback()

    assert conflicts(db) == []


def test_a_correction_that_removes_the_cause_deletes_the_open_conflict(
    db: Session, chart: None
) -> None:
    stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)

    correct(b, dose=500)
    detect_conflicts(db, 1)

    assert conflicts(db) == []


def test_a_correction_that_changes_the_difference_updates_the_reasons(
    db: Session, chart: None
) -> None:
    a = stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)
    before = db.scalars(select(Conflict)).one().id

    correct(b, dose=500, frequency="once daily")
    detect_conflicts(db, 1)

    assert conflicts(db) == [("C1", a.id, b.id, "open", [
        "Frequency: BID in discharge_summary.pdf, once daily in prescription.pdf."])]
    assert db.scalars(select(Conflict)).one().id == before


def test_a_rejected_fact_takes_its_open_conflicts_with_it(db: Session, chart: None) -> None:
    stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)

    b.status = FactStatus.rejected
    detect_conflicts(db, 1)

    assert conflicts(db) == []


def test_detection_sees_the_callers_unsaved_changes(db: Session, chart: None) -> None:
    # Request sessions do not autoflush; a review rejects and detects before it commits.
    stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)
    db.commit()
    db.autoflush = False

    b.status = FactStatus.rejected
    detect_conflicts(db, 1)

    assert conflicts(db) == []


@pytest.mark.parametrize("decided", [ConflictStatus.resolved, ConflictStatus.dismissed])
def test_a_decided_conflict_stays_as_it_is(
    db: Session, chart: None, decided: ConflictStatus
) -> None:
    a = stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)
    conflict = db.scalars(select(Conflict)).one()
    conflict.status, conflict.note = decided, "Confirmed 1000 mg with the patient."
    reasons = list(conflict.reasons)

    correct(b, dose=500, frequency="once daily")  # found again, with other reasons
    detect_conflicts(db, 1)
    assert conflicts(db) == [("C1", a.id, b.id, decided.value, reasons)]

    correct(b, dose=500, frequency="BID")  # not found again
    detect_conflicts(db, 1)
    assert conflicts(db) == [("C1", a.id, b.id, decided.value, reasons)]


def test_detection_sees_a_decision_its_session_has_not_seen(db: Session, chart: None) -> None:
    # A decision another transaction committed while this one waited on the lock: the
    # session still holds the conflict as open, and must not delete it on that copy.
    stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)
    db.commit()
    held = db.scalars(select(Conflict)).one()
    assert held.status is ConflictStatus.open
    db.execute(update(Conflict).values(status=ConflictStatus.resolved, note="Checked."),
               execution_options={"synchronize_session": False})
    assert held.status is ConflictStatus.open  # the session's copy is stale

    correct(b, dose=500)  # not found again: an open conflict would be deleted
    detect_conflicts(db, 1)

    assert [c[3] for c in conflicts(db)] == ["resolved"]


def test_detection_leaves_the_models_c5_alone(db: Session, chart: None) -> None:
    a = stored_fact(db, DISCHARGE)
    b = stored_fact(db, PRESCRIPTION)
    db.add(Conflict(patient_id=1, rule=ConflictRule.c5, fact_a_id=a.id, fact_b_id=b.id,
                    reasons=["The model found a contradiction."]))

    detect_conflicts(db, 1)

    assert conflicts(db) == [("C5", a.id, b.id, "open", ["The model found a contradiction."])]


def test_detection_dates_documents_for_c3(db: Session, chart: None) -> None:
    a = stored_fact(db, DISCHARGE, "lisinopril", active=False)
    b = stored_fact(db, PRESCRIPTION, "lisinopril")

    detect_conflicts(db, 1)

    assert [c[:3] for c in conflicts(db)] == [("C3", a.id, b.id)]


def test_detection_reads_only_the_patients_own_facts(db: Session, chart: None) -> None:
    stored_fact(db, DISCHARGE)
    other = stored_fact(db, OTHER_PATIENTS, dose=1000)

    detect_conflicts(db, 1)
    detect_conflicts(db, 2)

    assert conflicts(db, 1) == []
    assert conflicts(db, 2) == []
    assert other.id is not None


def test_detection_uses_the_generic_names_from_normalization(db: Session, chart: None) -> None:
    a = stored_fact(db, DISCHARGE, "Glucophage XR")
    b = stored_fact(db, PRESCRIPTION, dose=1000)
    detect_conflicts(db, 1)
    assert conflicts(db) == []  # different names as written, no generic name yet

    a.normalized_name = b.normalized_name = "metformin"
    detect_conflicts(db, 1)
    assert [c[:3] for c in conflicts(db)] == [("C1", a.id, b.id)]


def test_detection_of_an_unknown_patient_does_nothing(db: Session, chart: None) -> None:
    detect_conflicts(db, 99)

    assert db.scalars(select(Conflict)).all() == []


def test_every_lock_is_for_no_key_update(db: Session, chart: None) -> None:
    # FOR UPDATE on a fact, a patient or a conflict would block the FOR KEY SHARE that inserting a
    # conflict or an audit entry takes on it, and deadlock a review with a reading
    # (detect_conflicts, Lock order). SQLite has no row locks, so check what each
    # query would say to PostgreSQL.
    fact = stored_fact(db, DISCHARGE)
    db.add(User(id=CLINICIAN, email="pnair@clinic.example", full_name="Priya Nair",
                role=Role.clinician, password_hash="x"))
    db.flush()
    db.add(PatientAssignment(user_id=CLINICIAN, patient_id=1))
    db.commit()
    sent: list[str] = []

    @event.listens_for(db, "do_orm_execute")
    def capture(state: ORMExecuteState) -> None:
        statement = state.statement
        if isinstance(statement, Select):
            sent.append(str(statement.compile(dialect=postgresql.dialect())))

    def locks(table: str) -> list[str]:
        return [s for s in sent if " FOR " in s and f"FROM {table} " in s]

    db.expire_all()  # so the review's get() queries the database, not the identity map
    _visible_fact(db, db.get_one(User, CLINICIAN), fact.id, for_update=True)
    locked_by_review = locks("facts")
    sent.clear()
    normalize_patient(db, 1, ModelClient(FakeBackend(), sleep=lambda _: None))
    locked_by_normalization = locks("facts")
    sent.clear()
    detect_conflicts(db, 1)
    patient_locked_by_detection = locks("patients")
    conflicts_locked_by_detection = locks("conflicts")

    for locked in (locked_by_review, locked_by_normalization, patient_locked_by_detection,
                   conflicts_locked_by_detection):
        assert len(locked) == 1
        assert locked[0].rstrip().endswith("FOR NO KEY UPDATE"), locked[0]
