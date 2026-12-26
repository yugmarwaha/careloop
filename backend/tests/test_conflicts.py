import json
from collections import defaultdict
from datetime import date
from itertools import count
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import REPO_ROOT
from app.conflicts import (
    Conflict,
    ConflictRule,
    RuleFact,
    detect_conflicts,
    find_conflicts,
)
from app.facts import (
    ExtractedFact,
    Fact,
    FactKind,
    FactValues,
)
from app.tables import Document, ExtractionRunRow, FactRow, Patient
from app.users import Role, User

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


@pytest.mark.parametrize(("a", "b"), [(1, 4), (4, None)])
def test_a_conflict_cannot_hold_another_patients_fact(
    db: Session, facts: None, a: int, b: int | None
) -> None:
    db.add(conflict(ConflictRule.c1 if b else ConflictRule.c4, a, b, patient=1))
    with pytest.raises(IntegrityError):
        db.commit()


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


# C1


def test_c1_gives_one_reason_per_field_that_differs() -> None:
    # Same amount per day, different instructions (016).
    a = drug("metformin", dose=500, frequency="BID")
    b = drug("metformin", "prescription.pdf", dose=1000, frequency="once daily", route="IV")

    assert found(a, b)[0][3] == (
        "Dose: 500 mg in discharge_summary.pdf, 1000 mg in prescription.pdf.",
        "Frequency: BID in discharge_summary.pdf, once daily in prescription.pdf.",
        "Route: by mouth in discharge_summary.pdf, IV in prescription.pdf.",
    )


# C2


def test_c2_flags_an_allergy_and_a_drug_of_the_same_class() -> None:
    a = allergy("Penicillin V", generic="penicillin v", drug_class="penicillins")
    b = drug("amoxicillin", "prescription.pdf", generic="amoxicillin", drug_class="penicillins")

    assert found(a, b) == [("C2", a.id, b.id, (
        ("Allergy to Penicillin V (discharge_summary.pdf); amoxicillin (prescription.pdf) "
        "is also a penicillin."),))]


# C3


def test_c3_flags_a_drug_stopped_then_listed_as_active_later() -> None:
    a = drug("lisinopril", active=False)
    b = drug("lisinopril", "prescription.pdf", OCT_9)

    assert found(a, b) == [("C3", a.id, b.id, (
        ("lisinopril was stopped in discharge_summary.pdf (02 Sep 2026) and is listed as "
        "active in prescription.pdf (09 Oct 2026)."),))]


# C4


def test_c4_flags_a_lab_result_without_a_unit_or_any_result() -> None:
    cases: list[tuple[dict[str, Any], str]] = [
        ({"value": 5.9}, "unit"),
        ({}, "result"),
    ]
    for values, missing in cases:
        a = fact(FactKind.lab_result, "Potassium", "lab_report.pdf", **values)

        assert found(a)[0][3] == (f"No {missing} for Potassium in lab_report.pdf.",)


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


def test_detection_reads_only_the_patients_own_facts(db: Session, chart: None) -> None:
    stored_fact(db, DISCHARGE)
    other = stored_fact(db, OTHER_PATIENTS, dose=1000)

    detect_conflicts(db, 1)
    detect_conflicts(db, 2)

    assert conflicts(db, 1) == []
    assert conflicts(db, 2) == []
    assert other.id is not None


def test_detection_of_an_unknown_patient_does_nothing(db: Session, chart: None) -> None:
    detect_conflicts(db, 99)

    assert db.scalars(select(Conflict)).all() == []
