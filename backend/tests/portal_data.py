"""One patient's record for the portal tests (`test_portal.py`, `test_portal_api.py`).

Every staff-only text holds `CANARY`: review and correction notes, a corrected fact's
original values, conflict reasons and notes, `problems`, a failure reason, page text,
a summary sentence, a hidden document's reason, and every staff email. A portal answer
must never contain it. The patient's own record (names, quotes, file names) does not.
"""

from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.conflicts import Conflict, ConflictRule, ConflictStatus
from app.fact_review import FactReview
from app.facts import (
    ExtractedFact,
    Fact,
    FactCorrection,
    FactKind,
    FactStatus,
    FactValues,
    TextSource,
)
from app.summary import Summary, SummarySentence, SummaryStatus
from app.tables import (
    Document,
    DocumentPageRow,
    DocumentStatus,
    DocumentType,
    ExtractionRunRow,
    FactRow,
    Patient,
)
from app.users import PatientAssignment, Role, User

CANARY = "CANARY"
NURSE, CLINICIAN, ADMIN, OTHER_NURSE, FORMER, PATIENT, OTHER_PATIENT = 1, 2, 3, 4, 5, 6, 7

# The documents of patient 1, and patient 2's one document.
DISCHARGE, LABS, RX, HIDDEN, OTHERS = 1, 2, 3, 4, 5
# Patient 1's facts, by what they test.
(METFORMIN, LISINOPRIL, ASPIRIN, PENICILLIN, GOUT, OLD_HBA1C, NEW_HBA1C, POTASSIUM,
 WARFARIN, DIABETES, OTHER_LDL) = range(1, 12)
PDF = b"%PDF-1.4\n% a synthetic test file\n"
REVIEWED = datetime(2026, 12, 3, 15, 0, tzinfo=UTC)


def _fact(kind: FactKind, name: str, quote: str, **values: Any) -> ExtractedFact:
    return ExtractedFact(kind=kind, name=name, quote=quote, page=2, confidence=0.95, **values)


def add_record(db: Session, uploads: Path) -> None:
    """Patient 1, Daniel Reyes, with:

    - DISCHARGE (dated 3 Jun 2026, Done, its file on disk): metformin 500 mg BID by
      mouth (approved, with a review note), lisinopril (corrected from 10 to 20 mg),
      aspirin (stopped, pending), a penicillin allergy (approved), gout (rejected), and
      HbA1c 7.9 % on 3 Jun 2026 (approved);
    - LABS (dated 2 Oct 2026, Done): hba1c 7.2 % with no date of its own (pending),
      potassium (Unverified: its value failed a check), and type 2 diabetes (approved);
    - RX (no date, uploaded 5 Oct 2026, Failed);
    - HIDDEN (hidden from the portal): warfarin, approved.

    Metformin and aspirin are in an open C5; penicillin and the old HbA1c in a resolved
    C5. The nurse, the clinician, an admin and a deactivated clinician are assigned to
    patient 1. PATIENT is patient 1's portal account, OTHER_PATIENT patient 2's."""
    db.add_all([
        Patient(id=1, mrn="SYN-00412", full_name="Daniel Reyes",
                date_of_birth=date(1961, 3, 2), sex="male"),
        Patient(id=2, mrn="SYN-00977", full_name="Amara Osei"),
    ])
    db.flush()
    staff = [(NURSE, "Nkem Okafor", Role.nurse), (CLINICIAN, "Priya Nair", Role.clinician),
             (ADMIN, "Ada Admin", Role.admin), (OTHER_NURSE, "Tom Lee", Role.nurse),
             (FORMER, "Lars Berg", Role.clinician)]
    db.add_all([User(id=user_id, email=f"{CANARY.lower()}{user_id}@clinic.example",
                     full_name=name, role=role, password_hash="x",
                     is_active=user_id != FORMER)
                for user_id, name, role in staff])
    db.add_all([
        User(id=PATIENT, email="syn-00412@patient.example", full_name="Daniel Reyes",
             role=Role.patient, password_hash="x", patient_id=1),
        User(id=OTHER_PATIENT, email="syn-00977@patient.example", full_name="Amara Osei",
             role=Role.patient, password_hash="x", patient_id=2),
    ])
    db.flush()
    db.add_all([PatientAssignment(user_id=user_id, patient_id=1)
                for user_id in (NURSE, CLINICIAN, ADMIN, FORMER)])
    db.add(PatientAssignment(user_id=OTHER_NURSE, patient_id=2))

    documents = [
        (DISCHARGE, 1, "discharge_lakeview.pdf", DocumentType.discharge_summary,
         date(2026, 6, 3), DocumentStatus.done, NURSE),
        (LABS, 1, "labs_1002.pdf", DocumentType.lab_report, date(2026, 10, 2),
         DocumentStatus.done, CLINICIAN),
        (RX, 1, "rx_northside.jpg", DocumentType.prescription, None,
         DocumentStatus.failed, NURSE),
        (HIDDEN, 1, "misfiled.pdf", DocumentType.lab_report, date(2026, 11, 1),
         DocumentStatus.done, NURSE),
        (OTHERS, 2, "osei_labs.pdf", DocumentType.lab_report, date(2026, 9, 9),
         DocumentStatus.done, OTHER_NURSE),
    ]
    for doc_id, patient_id, name, doc_type, day, doc_status, uploader in documents:
        path = uploads / str(patient_id) / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(PDF)
        db.add(Document(
            id=doc_id, patient_id=patient_id, filename=name, mime_type="application/pdf",
            storage_path=f"{patient_id}/{name}", doc_type=doc_type, document_date=day,
            status=doc_status, uploaded_by=uploader,
            failure_reason=f"{CANARY} could not be read." if doc_status is
            DocumentStatus.failed else None,
            created_at=datetime(2026, 10, doc_id + 1, 9, tzinfo=UTC),
            portal_hidden_at=REVIEWED if doc_id == HIDDEN else None,
            portal_hidden_by=NURSE if doc_id == HIDDEN else None,
            portal_hidden_reason=f"{CANARY} filed under the wrong patient"
            if doc_id == HIDDEN else None,
        ))
        db.flush()
        db.add(ExtractionRunRow(id=doc_id, document_id=doc_id, model_name="m",
                                prompt_version="v1"))
        db.add(DocumentPageRow(document_id=doc_id, page=2, source=TextSource.pdf_text,
                               text=f"{CANARY} page text of {name}"))
    db.flush()

    lisinopril_ai = _fact(FactKind.medication, f"{CANARY} lisinopril", "Lisinopril 10 mg daily",
                          dose=10, dose_unit_text="mg", frequency="daily")
    facts: list[tuple[int, int, FactStatus, ExtractedFact]] = [
        (METFORMIN, DISCHARGE, FactStatus.approved,
         _fact(FactKind.medication, "metformin", "Metformin 500 mg twice daily", dose=500,
               dose_unit_text="mg", frequency="BID", route="PO", active=True)),
        (LISINOPRIL, DISCHARGE, FactStatus.corrected, lisinopril_ai),
        (ASPIRIN, DISCHARGE, FactStatus.pending,
         _fact(FactKind.medication, "aspirin", "Aspirin 81 mg, stopped", dose=81,
               dose_unit_text="mg", active=False)),
        (PENICILLIN, DISCHARGE, FactStatus.approved,
         _fact(FactKind.allergy, "penicillin", "Penicillin (rash)", reaction="rash")),
        (GOUT, DISCHARGE, FactStatus.rejected,
         _fact(FactKind.diagnosis, "gout", "History of gout")),
        (OLD_HBA1C, DISCHARGE, FactStatus.approved,
         _fact(FactKind.lab_result, "HbA1c", "HbA1c 7.9 %", value=7.9, value_unit_text="%",
               fact_date=date(2026, 6, 3))),
        (NEW_HBA1C, LABS, FactStatus.pending,
         _fact(FactKind.lab_result, "hba1c", "HbA1c 7.2 %", value=7.2, value_unit_text="%")),
        (POTASSIUM, LABS, FactStatus.unverified,
         _fact(FactKind.lab_result, "potassium", "Potassium 43 mmol/L", value=4.3,
               value_unit_text="mmol/L")),
        (DIABETES, LABS, FactStatus.approved,
         _fact(FactKind.diagnosis, "type 2 diabetes", "Type 2 diabetes")),
        (WARFARIN, HIDDEN, FactStatus.approved,
         _fact(FactKind.medication, "warfarin", "Warfarin 5 mg", dose=5, dose_unit_text="mg")),
    ]
    for fact_id, doc_id, fact_status, extracted in facts:
        correction = None
        if fact_status is FactStatus.corrected:
            values = FactValues(kind=FactKind.medication, name="lisinopril", dose=20,
                                dose_unit_text="mg", frequency="daily")
            correction = FactCorrection(values=values, note=f"{CANARY} correction note",
                                        corrected_by=CLINICIAN, corrected_at=REVIEWED)
        problems = [f"{CANARY} the value is not in the quote"] \
            if fact_status is FactStatus.unverified else []
        db.add(FactRow.from_fact(Fact(id=fact_id, run_id=doc_id, document_id=doc_id,
                                      patient_id=1, status=fact_status, extracted=extracted,
                                      correction=correction, problems=problems)))
    db.add(FactRow.from_fact(Fact(
        id=OTHER_LDL, run_id=OTHERS, document_id=OTHERS, patient_id=2,
        status=FactStatus.approved,
        extracted=_fact(FactKind.lab_result, "LDL", "LDL 132 mg/dL", value=132))))
    db.flush()
    for fact_id in (METFORMIN, LISINOPRIL, PENICILLIN, GOUT, OLD_HBA1C, DIABETES, WARFARIN,
                    OTHER_LDL):
        db.add(FactReview(fact_id=fact_id, reviewed_by=CLINICIAN, reviewed_at=REVIEWED,
                          note=f"{CANARY} review note {fact_id}"))
    db.add_all([
        Conflict(id=1, patient_id=1, rule=ConflictRule.c5, fact_a_id=METFORMIN,
                 fact_b_id=ASPIRIN, reasons=[f"{CANARY} both blood thinners"],
                 prompt_version="contradictions-v1"),
        Conflict(id=2, patient_id=1, rule=ConflictRule.c5, fact_a_id=PENICILLIN,
                 fact_b_id=OLD_HBA1C, reasons=[f"{CANARY} resolved reason"],
                 prompt_version="contradictions-v1", status=ConflictStatus.resolved,
                 note=f"{CANARY} conflict note", decided_by=CLINICIAN, decided_at=REVIEWED),
    ])
    summary = Summary(patient_id=1, status=SummaryStatus.ready, requested_by=CLINICIAN,
                      finished_at=REVIEWED)
    db.add(summary)
    db.flush()
    db.add(SummarySentence(summary_id=summary.id, position=0,
                           text=f"{CANARY} the clinician summary sentence.",
                           fact_ids=[METFORMIN], kept=True))
    db.commit()
