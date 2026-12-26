"""What the portal shows of a record (`app/portal.py`), read from the database.

The record is `portal_data.add_record`'s; `test_portal_api.py` checks the endpoints."""

from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.portal import (
    PortalItem,
    Verification,
    portal_items,
)
from tests.portal_data import (
    ASPIRIN,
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
