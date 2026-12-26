import json
from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from app.facts import (
    ExtractedFact,
    Extraction,
    Fact,
    FactCorrection,
    FactKind,
    FactStatus,
    FactValues,
    ScannedExtraction,
    Unit,
    comparable_dose,
    derived_columns,
    parse_frequency,
    parse_route,
    parse_unit,
)
from app.model_client import FakeBackend, ModelClient
from tests import model_responses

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


def test_extraction_parses_model_json_through_the_model_client() -> None:
    client = ModelClient(FakeBackend([json.dumps({"facts": [METFORMIN]})]), sleep=lambda _: None)

    extraction = client.generate("Extract", Extraction)

    assert extraction.facts[0].kind is FactKind.medication
    assert extraction.facts[0].quote == "Metformin 500 mg BID"


def test_empty_answer_is_an_empty_extraction() -> None:
    # The mock provider answers "{}" once its script runs out.
    assert Extraction.model_validate_json("{}") == Extraction()
    assert ScannedExtraction.model_validate_json("{}") == ScannedExtraction()


@pytest.mark.parametrize("bad", [{"page": 0}, {"confidence": 1.5}, {"kind": "symptom"}])
def test_out_of_range_or_unknown_values_are_rejected(bad: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ExtractedFact.model_validate(METFORMIN | bad)


def test_only_images_ask_model_for_page_text() -> None:
    assert "pages" not in Extraction.model_json_schema()["properties"]
    assert "pages" in ScannedExtraction.model_json_schema()["properties"]


def test_model_schema_leaves_out_fields_the_app_sets() -> None:
    fields = Extraction.model_json_schema()["$defs"]["ExtractedFact"]["properties"]

    assert {"quote", "page", "confidence", "dose_unit_text"} <= fields.keys()
    for app_only in ("status", "times_per_day", "dose_unit", "drug_class"):
        assert app_only not in fields


@pytest.mark.parametrize(
    ("text", "unit"),
    [("mg", Unit.mg), (" MCG ", Unit.mcg), ("µg", Unit.mcg),
     ("\u03bcg", Unit.mcg), ("mg/dL", Unit.mg_dL),
     ("tablet", None), (None, None)],
)  # fmt: skip
def test_parse_unit_maps_spellings_and_leaves_the_rest_empty(
    text: str | None, unit: Unit | None
) -> None:
    assert parse_unit(text) is unit


def test_correction_needs_no_evidence_and_keeps_model_values() -> None:
    fact = Fact(
        id=1, run_id=1, document_id=1, patient_id=1,
        extracted=ExtractedFact.model_validate(METFORMIN),
    )  # fmt: skip
    assert fact.current().dose == 500

    fact.status = FactStatus.corrected
    fact.correction = FactCorrection(
        values=FactValues(kind=FactKind.medication, name="metformin", dose=850),
        corrected_by=7,
        corrected_at=datetime.now(UTC),
    )

    assert fact.extracted.dose == 500
    assert fact.current().dose == 850


@pytest.mark.parametrize(
    ("written", "per_day"),
    # One row per way of reading a frequency, not per spelling in the table: the
    # spellings in the labels and the recordings are checked by the test below.
    [
        ("Once  Daily", 1), ("b.i.d.", 2), ("q6h", 4), ("every other day", 0.5),
        ("weekly", 1 / 7),
        ("three times daily for 10 days", 3), ("BID for  1 week", 2),
        ("once daily for two weeks", 1),
        ("as needed for 10 days", None), ("for 10 days", None), ("with meals", None),
        (None, None),
    ],
)
def test_a_frequency_as_written_gives_doses_per_day(written: str | None, per_day: float | None) -> None:
    assert parse_frequency(written) == per_day


def test_every_frequency_in_the_labels_and_model_recordings_is_understood_or_as_needed() -> None:
    written = {f["frequency"] for path in model_responses.documents()
               for answer in (model_responses.labelled(path),
                              json.loads(model_responses.recorded(path)))
               for f in answer["facts"] if f.get("frequency")}
    unknown = {w for w in written if parse_frequency(w) is None and w != "as needed"}
    assert unknown == set()


def test_derived_columns_come_from_the_values_as_written() -> None:
    values = FactValues(kind=FactKind.medication, name="levothyroxine", dose=75,
                        dose_unit_text="mcg", frequency="once daily")
    assert derived_columns(values) == {"times_per_day": 1, "dose_unit": Unit.mcg, "value_unit": None}


@pytest.mark.parametrize(
    ("written", "route"),
    [("  By   Mouth ", "oral"), ("PO", "oral"), ("IV", "intravenous"),
     ("SubQ", "subcutaneous"), ("IM", "intramuscular"),
     ("by inhalation", "inhalation"), ("", None), (None, None)],
)  # fmt: skip
def test_a_route_as_written_gives_one_comparable_word(written: str | None, route: str | None) -> None:
    assert parse_route(written) == route


def test_every_route_in_the_labels_and_model_recordings_means_oral() -> None:
    # The synthetic documents only have oral drugs. However the model spells the route
    # ("by mouth", "mouth", "PO"), every spelling must parse to oral, or rule C1 would
    # see two routes for one drug.
    written = {f["route"] for path in model_responses.documents()
               for answer in (model_responses.labelled(path),
                              json.loads(model_responses.recorded(path)))
               for f in answer["facts"] if f.get("route")}
    assert {"oral", "by mouth"} <= written
    assert {parse_route(w) for w in written} == {"oral"}


@pytest.mark.parametrize(
    ("first", "second"),
    [((0.075, Unit.mg), (75, Unit.mcg)), ((1, Unit.g), (1000, Unit.mg)),
     ((0.1, Unit.mg), (100, Unit.mcg)), ((10, Unit.mL), (10, Unit.mL))],
)  # fmt: skip
def test_equal_doses_in_other_units_compare_equal(
    first: tuple[float, Unit], second: tuple[float, Unit]
) -> None:
    assert comparable_dose(*first) == comparable_dose(*second)


@pytest.mark.parametrize(
    ("first", "second"),
    [((500, Unit.mg), (1000, Unit.mg)), ((50, Unit.mcg), (50, Unit.mg)),
     ((10, Unit.mL), (10, Unit.units))],
)  # fmt: skip
def test_different_doses_compare_different(
    first: tuple[float, Unit], second: tuple[float, Unit]
) -> None:
    assert comparable_dose(*first) != comparable_dose(*second)


@pytest.mark.parametrize(("dose", "unit"), [(None, Unit.mg), (500, None), (None, None)])
def test_a_dose_without_an_amount_or_a_comparable_unit_is_not_compared(
    dose: float | None, unit: Unit | None
) -> None:
    assert comparable_dose(dose, unit) is None


def test_a_stored_fact_gives_its_id_and_an_unsaved_one_raises() -> None:
    extracted = ExtractedFact.model_validate(METFORMIN)
    stored = Fact(id=7, run_id=1, document_id=1, patient_id=1, extracted=extracted)

    assert stored.stored_id == 7
    with pytest.raises(ValueError, match="not stored yet"):
        _ = Fact(run_id=1, document_id=1, patient_id=1, extracted=extracted).stored_id
