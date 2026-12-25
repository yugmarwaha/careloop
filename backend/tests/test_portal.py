"""What the portal shows of a record (`app/portal.py`), read from the database.

The record is `portal_data.add_record`'s; `test_portal_api.py` checks the endpoints."""

from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.fact_review import reopen
from app.facts import FactKind
from app.portal import (
    PortalItem,
    Verification,
    care_team,
    plain_frequency,
    plain_route,
    portal_items,
    portal_record,
)
from app.tables import FactRow
from app.users import User
from tests.portal_data import (
    ASPIRIN,
    CLINICIAN,
    DIABETES,
    GOUT,
    LISINOPRIL,
    METFORMIN,
    NEW_HBA1C,
    OLD_HBA1C,
    OTHER_LDL,
    PENICILLIN,
    POTASSIUM,
    WARFARIN,
    add_record,
)


@pytest.fixture
def items(db: Session, tmp_path: Path) -> dict[int, PortalItem]:
    add_record(db, tmp_path)
    return {item.fact_id: item for item in portal_items(db, 1)}


def test_an_approved_fact_is_verified_with_who_and_when(items: dict[int, PortalItem]) -> None:
    metformin = items[METFORMIN]

    assert metformin.verification is Verification.verified
    assert metformin.verified_by_name == "Priya Nair"
    assert metformin.verified_at is not None
    assert metformin.verified_at.replace(tzinfo=UTC) == datetime(2026, 12, 3, 15, tzinfo=UTC)
    assert (metformin.dose, metformin.dose_unit_text) == (500, "mg")
    assert (metformin.how_often, metformin.how_taken) == ("2 times a day", "by mouth")
    assert metformin.quote == "Metformin 500 mg twice daily"
    assert (metformin.corrected, metformin.amount_hidden) == (False, False)
    assert (metformin.doc_type, metformin.document_date, metformin.page) == (
        "discharge_summary", date(2026, 6, 3), 2)


def test_a_corrected_fact_shows_only_the_clinicians_values(
    items: dict[int, PortalItem],
) -> None:
    lisinopril = items[LISINOPRIL]

    assert lisinopril.verification is Verification.verified
    assert lisinopril.corrected is True
    assert (lisinopril.name, lisinopril.dose) == ("lisinopril", 20)
    assert "CANARY" not in lisinopril.model_dump_json()  # The model's name and 10 mg


def test_a_pending_fact_keeps_its_values_and_is_not_yet_verified(
    items: dict[int, PortalItem],
) -> None:
    aspirin = items[ASPIRIN]

    assert aspirin.verification is Verification.not_yet_verified
    assert (aspirin.verified_by_name, aspirin.verified_at) == (None, None)
    assert (aspirin.dose, aspirin.quote, aspirin.amount_hidden) == (81, "Aspirin 81 mg, stopped",
                                                                    False)


def test_an_unverified_fact_shows_no_amount_unit_or_quote(items: dict[int, PortalItem]) -> None:
    potassium = items[POTASSIUM]

    assert potassium.verification is Verification.not_yet_verified
    assert potassium.amount_hidden is True
    assert (potassium.value, potassium.value_text, potassium.value_unit_text,
            potassium.quote) == (None, None, None, None)
    assert potassium.name == "potassium"  # still named, so the patient can look it up
    assert "CANARY" not in potassium.model_dump_json()  # its problems


def test_rejected_facts_hidden_documents_and_other_patients_are_left_out(
    items: dict[int, PortalItem],
) -> None:
    assert GOUT not in items  # rejected
    assert WARFARIN not in items  # on a document hidden from the portal
    assert OTHER_LDL not in items  # another patient's
    assert set(items) == {METFORMIN, LISINOPRIL, ASPIRIN, PENICILLIN, OLD_HBA1C, NEW_HBA1C,
                          POTASSIUM, DIABETES}


def test_a_reopened_fact_is_not_yet_verified_again(db: Session, tmp_path: Path) -> None:
    add_record(db, tmp_path)
    clinician, row = db.get(User, CLINICIAN), db.get(FactRow, DIABETES)
    assert clinician is not None and row is not None

    reopen(db, clinician, row, note="undo")

    diabetes = next(i for i in portal_items(db, 1) if i.fact_id == DIABETES)
    assert diabetes.verification is Verification.not_yet_verified
    assert diabetes.verified_by_name is None


def test_an_open_conflict_marks_both_its_facts_and_a_resolved_one_neither(
    items: dict[int, PortalItem],
) -> None:
    marked = {fact_id for fact_id, item in items.items() if item.in_open_conflict}

    assert marked == {METFORMIN, ASPIRIN}  # the resolved one held penicillin and HbA1c


def test_the_record_groups_tests_by_name_newest_first_and_stopped_medicines_apart(
    items: dict[int, PortalItem],
) -> None:
    record = portal_record(list(items.values()))

    [hba1c, potassium] = record.test_results
    # "HbA1c" and "hba1c" are one test. The newer has no date of its own, so it is
    # placed by its document's date, 2 Oct 2026, after the older one's 3 Jun 2026.
    assert [r.fact_id for r in hba1c.results] == [NEW_HBA1C, OLD_HBA1C]
    assert hba1c.name == "hba1c"  # as the newest result names it
    assert [r.fact_id for r in potassium.results] == [POTASSIUM]
    assert [i.fact_id for i in record.stopped_medicines] == [ASPIRIN]
    assert ASPIRIN not in [i.fact_id for i in record.medicines]
    assert [i.fact_id for i in record.allergies] == [PENICILLIN]
    assert [i.fact_id for i in record.conditions] == [DIABETES]


def test_verified_items_come_first_in_each_section(items: dict[int, PortalItem]) -> None:
    pending_first = items[ASPIRIN].model_copy(update={"active": True, "name": "aardvarkol"})
    record = portal_record([pending_first, items[METFORMIN], items[LISINOPRIL]])

    assert [i.name for i in record.medicines] == ["lisinopril", "metformin", "aardvarkol"]
    assert all(i.kind is FactKind.medication for i in record.medicines)


def test_the_care_team_is_active_assigned_staff_with_no_email(db: Session, tmp_path: Path
                                                              ) -> None:
    add_record(db, tmp_path)

    team = care_team(db, 1)

    # The admin is assigned too, and Lars Berg is deactivated: neither is listed.
    assert [(m.name, m.role) for m in team] == [("Nkem Okafor", "nurse"),
                                               ("Priya Nair", "clinician")]
    assert set(team[0].model_dump()) == {"name", "role"}


@pytest.mark.parametrize(
    ("written", "plain"),
    [("BID", "2 times a day"), ("daily", "1 time a day"), ("three times daily", "3 times a day"),
     ("twice daily for 10 days", "2 times a day"), ("as needed", "as needed"),
     ("weekly", "weekly"), ("every other day", "every other day"), (None, None)],
)
def test_plain_frequency(written: str | None, plain: str | None) -> None:
    assert plain_frequency(written) == plain


@pytest.mark.parametrize(
    ("written", "plain"),
    [("oral", "by mouth"), ("PO", "by mouth"), ("by mouth", "by mouth"),
     ("topical", "on the skin"), ("inhaled", "breathed in"),
     ("SC", "as a shot under the skin"), ("IV", "through a vein"),
     ("intramuscular", "intramuscular"), ("Rectal", "Rectal"), (None, None)],
)
def test_plain_route(written: str | None, plain: str | None) -> None:
    assert plain_route(written) == plain
