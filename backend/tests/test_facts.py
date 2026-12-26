import pytest
from pydantic import ValidationError

from app.facts import (
    ExtractedFact,
    Unit,
    comparable_dose,
)

METFORMIN = {
    "kind": "medication",
    "name": "metformin",
    "dose": 500,
    "dose_unit_text": "mg",
    "frequency": "BID",
    "quote": "Metformin 500 mg BID",
    "page": 1,
    "confidence": 0.9,
}


def test_out_of_range_or_unknown_values_are_rejected() -> None:
    cases: list[dict[str, object]] = [
        {"page": 0},
        {"confidence": 1.5},
        {"kind": "symptom"},
    ]
    for bad in cases:
        with pytest.raises(ValidationError):
            ExtractedFact.model_validate(METFORMIN | bad)


def test_equal_doses_in_other_units_compare_equal() -> None:
    for first, second in [
        ((0.075, Unit.mg), (75, Unit.mcg)),
        ((1, Unit.g), (1000, Unit.mg)),
        ((0.1, Unit.mg), (100, Unit.mcg)),
        ((10, Unit.mL), (10, Unit.mL)),
    ]:
        assert comparable_dose(*first) == comparable_dose(*second)


def test_different_or_incomplete_doses_do_not_match() -> None:
    for dose, unit in [(None, Unit.mg), (500, None), (None, None)]:
        assert comparable_dose(dose, unit) is None
    for first, second in [
        ((500, Unit.mg), (1000, Unit.mg)),
        ((50, Unit.mcg), (50, Unit.mg)),
        ((10, Unit.mL), (10, Unit.units)),
    ]:
        assert comparable_dose(*first) != comparable_dose(*second)
