"""The Synthea extract: how RxNorm names, frequencies and names are read, how a bundle
becomes a record, and what the committed records in `synthea/` may and may not hold."""

import json
from pathlib import Path
from typing import Any

import pytest

import extract_synthea
from extract_synthea import (
    EXTRACT_DIR,
    SELECTION,
    as_needed,
    clean_name,
    extract_patient,
    parse_medication,
    times_per_day,
    without_tag,
)


@pytest.mark.parametrize(
    ("text", "name", "strength", "unit", "route", "form"),
    [
        ("lisinopril 10 MG Oral Tablet", "lisinopril", 10, "mg", "oral", "tablet"),
        # Tall-man lettering and salts go; the strength keeps its decimals.
        ("amLODIPine 2.5 MG Oral Tablet", "amlodipine", 2.5, "mg", "oral", "tablet"),
        ("Levothyroxine Sodium 0.075 MG Oral Tablet", "levothyroxine", 0.075, "mg",
         "oral", "tablet"),
        ("24 HR metoprolol succinate 100 MG Extended Release Oral Tablet", "metoprolol",
         100, "mg", "oral", "extended-release tablet"),
        # A brand in brackets is not part of the form.
        ("Ibuprofen 400 MG Oral Tablet [Ibu]", "ibuprofen", 400, "mg", "oral", "tablet"),
        ("Hydrocortisone 10 MG/ML Topical Cream", "hydrocortisone", 10, "mg/mL",
         "topical", "cream"),
        # No form: no route either, rather than a guess.
        ("doxycycline hyclate 100 MG", "doxycycline", 100, "mg", None, None),
    ],
)  # fmt: skip
def test_parse_medication_reads_single_ingredient_names(
    text: str, name: str, strength: float, unit: str, route: str, form: str
) -> None:
    assert parse_medication(text) == {
        "name": name, "strength": strength, "unit": unit, "route": route, "form": form
    }  # fmt: skip


@pytest.mark.parametrize(
    "text",
    [
        "Acetaminophen 300 MG / Hydrocodone Bitartrate 5 MG Oral Tablet",
        (
            "insulin isophane, human 70 UNT/ML / insulin, regular, human 30 UNT/ML "
            "Injectable Suspension [Humulin]"
        ),
        "NDA020800 0.3 ML Epinephrine 1 MG/ML Auto-Injector",
        "Nitroglycerin 0.4 MG/ACTUAT Mucosal Spray",
    ],
)
def test_parse_medication_skips_combinations_and_devices(text: str) -> None:
    assert parse_medication(text) is None


def test_times_per_day_and_as_needed() -> None:
    def dosage(frequency: int, period: float, unit: str) -> list[dict[str, object]]:
        repeat = {"frequency": frequency, "period": period, "periodUnit": unit}
        return [{"timing": {"repeat": repeat}, "asNeededBoolean": False}]

    assert times_per_day(dosage(1, 1, "d")) == 1
    assert times_per_day(dosage(1, 12, "h")) == 2
    assert times_per_day(dosage(1, 1, "wk")) == pytest.approx(1 / 7)
    assert times_per_day([{"text": "Take as needed.", "asNeededBoolean": True}]) is None
    assert times_per_day(None) is None
    assert times_per_day(dosage(1, 1, "mo")) is None  # a unit it does not know
    assert as_needed([{"text": "Take as needed.", "asNeededBoolean": True}])
    assert not as_needed(dosage(1, 1, "d"))
    assert not as_needed(None)


def test_names_and_terms_are_cleaned() -> None:
    assert clean_name("O'Reilly797") == "O'Reilly"
    assert without_tag("Cough (finding)") == "Cough"
    assert without_tag("Mold (organism)") == "Mold"
    assert without_tag("Penicillin V") == "Penicillin V"


# ---- A bundle into a record ---------------------------------------------------------

_DAILY = [{"timing": {"repeat": {"frequency": 1, "period": 1, "periodUnit": "d"}}}]


def _entry(resource_type: str, **fields: Any) -> dict[str, Any]:
    return {"resource": {"resourceType": resource_type, **fields}}


def _medication(text: str, status: str, authored: str, **fields: Any) -> dict[str, Any]:
    concept = {"text": text, "coding": [{"code": f"rx-{authored}"}]}
    return _entry(
        "MedicationRequest", status=status, medicationCodeableConcept=concept,
        authoredOn=f"{authored}T09:00:00-05:00", **fields,
    )  # fmt: skip


def _status(code: str) -> dict[str, Any]:
    return {"clinicalStatus": {"coding": [{"code": code}]}}


def _allergy(text: str, status: str, **fields: Any) -> dict[str, Any]:
    code = {"text": text}
    return _entry("AllergyIntolerance", code=code, **_status(status), **fields)


def _condition(text: str, onset: str, status: str | None = "active") -> dict[str, Any]:
    fields = _status(status) if status else {}
    return _entry(
        "Condition", code={"text": text}, onsetDateTime=f"{onset}T08:00:00-05:00",
        **fields,
    )  # fmt: skip


def _lab(
    loinc: str, taken: str, value: float | None = None, unit: str = "", **fields: Any
) -> dict[str, Any]:
    if value is not None:
        fields["valueQuantity"] = {"value": value, "unit": unit}
    return _entry(
        "Observation", code={"coding": [{"code": loinc}]},
        effectiveDateTime=f"{taken}T10:00:00-05:00", **fields,
    )  # fmt: skip


@pytest.fixture
def bundle() -> dict[str, Any]:
    """A small hand-written synthetic bundle in FHIR's shape, not Synthea output. Its
    names, ids and codes are made up so that no one mistakes them for a person. Each
    resource either passes the extract's filters or fails exactly one of them."""
    return {
        "resourceType": "Bundle",
        "entry": [
            _entry(
                "Patient", id="fake-patient-1", birthDate="1970-01-01", gender="female",
                name=[
                    {"use": "maiden", "given": ["Unused1"], "family": "Name2"},
                    {"use": "official", "given": ["Testa12", "Q3"],
                     "family": "Fakename45"},
                ],
            ),
            _entry("Encounter", id="fake-encounter-1"),
            # Three of one drug: the newest wins whichever order they come in.
            _medication("lisinopril 10 MG Oral Tablet", "active", "2020-01-01",
                        dosageInstruction=_DAILY),
            _medication("lisinopril 20 MG Oral Tablet", "active", "2022-03-01",
                        dosageInstruction=_DAILY),
            _medication("lisinopril 5 MG Oral Tablet", "active", "2019-06-01",
                        dosageInstruction=_DAILY),
            _medication("Ibuprofen 400 MG Oral Tablet", "active", "2021-05-05",
                        dosageInstruction=[{"asNeededBoolean": True}]),
            _medication("metformin hydrochloride 500 MG Oral Tablet", "stopped",
                        "2018-02-02", dosageInstruction=_DAILY),
            _medication(
                "Acetaminophen 300 MG / Hydrocodone Bitartrate 5 MG Oral Tablet",
                "active", "2021-07-07",
            ),
            _allergy("Penicillin V", "active", category=["medication"],
                     reaction=[{"manifestation": [{"text": "Hives (finding)"}]}]),
            _allergy("Mold (organism)", "active", category=["environment"]),
            _allergy("Peanut (substance)", "inactive", category=["food"]),
            _allergy("Allergy to dust (finding)", "active"),
            # The first onset seen for a disorder is kept.
            _condition("Hypertension (disorder)", "2015-04-04"),
            _condition("Hypertension (disorder)", "2010-01-01"),
            _condition("Asthma (disorder)", "2012-02-02", status="resolved"),
            _condition("Cough (finding)", "2023-03-03"),
            _condition("Anemia (disorder)", "2016-06-06", status=None),
            # eGFR comes first here but after Glucose in `LABS`, which sets the order.
            _lab("33914-3", "2022-01-10", 88.04, "mL/min/{1.73_m2}"),
            _lab("2339-0", "2020-01-10", 99.44, "mg/dL"),
            _lab("2339-0", "2022-01-10", 101.26, "mg/dL"),
            _lab("2339-0", "2019-01-10", 90.0, "mg/dL"),
            _lab("4548-4", "2022-01-10", valueCodeableConcept={"text": "Not done"}),
            _lab("8302-2", "2022-01-10", 170.0, "cm"),  # a code not in `LABS`
        ],
    }


def test_extract_patient_keeps_what_the_documents_need(bundle: dict[str, Any]) -> None:
    assert extract_patient(bundle, "SYN-99999") == {
        "mrn": "SYN-99999",
        "synthea_id": "fake-patient-1",
        "full_name": "Testa Q Fakename",  # the official name, without digits
        "date_of_birth": "1970-01-01",
        "sex": "female",
        # Active, single-ingredient and the newest of each name; stopped and
        # combination products left out.
        "medications": [
            {
                "rxnorm": "rx-2021-05-05", "as_written": "Ibuprofen 400 MG Oral Tablet",
                "name": "ibuprofen", "strength": 400.0, "unit": "mg", "route": "oral",
                "form": "tablet", "as_needed": True, "times_per_day": None,
                "started": "2021-05-05",
            },
            {
                "rxnorm": "rx-2022-03-01", "as_written": "lisinopril 20 MG Oral Tablet",
                "name": "lisinopril", "strength": 20.0, "unit": "mg", "route": "oral",
                "form": "tablet", "as_needed": False, "times_per_day": 1.0,
                "started": "2022-03-01",
            },
        ],
        # Active only, findings left out, tags taken off the substance and reaction.
        "allergies": [
            {"substance": "Mold", "category": "environment", "reaction": None},
            {"substance": "Penicillin V", "category": "medication",
             "reaction": "Hives"},
        ],
        # Active disorders only: not resolved, not a finding, not without a status.
        "conditions": [{"name": "Hypertension", "onset": "2015-04-04"}],
        # The newest value of each lab in `LABS`, rounded, in `LABS` order, with
        # Synthea's eGFR unit written as a report prints it.
        "labs": [
            {"loinc": "2339-0", "name": "Glucose", "value": 101.3, "unit": "mg/dL",
             "date": "2022-01-10"},
            {"loinc": "33914-3", "name": "eGFR", "value": 88.0, "unit": "mL/min/1.73m2",
             "date": "2022-01-10"},
        ],
    }  # fmt: skip


def test_main_writes_one_file_per_selected_patient(
    bundle: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fhir, out = tmp_path / "fhir", tmp_path / "synthea"
    fhir.mkdir()
    out.mkdir()
    monkeypatch.setattr(extract_synthea, "EXTRACT_DIR", out)
    monkeypatch.setattr(extract_synthea, "SELECTION", {"fake-patient-1": "SYN-99999"})
    other = json.loads(json.dumps(bundle))
    other["entry"][0]["resource"]["id"] = "fake-patient-2"
    files = {
        "selected.json": bundle,
        "not_selected.json": other,  # a patient Synthea made but we did not choose
        "hospitalInformation.json": {"resourceType": "Bundle", "entry": []},
        "not_a_bundle.json": {"resourceType": "Parameters"},
    }
    for name, content in files.items():
        (fhir / name).write_text(json.dumps(content), encoding="utf-8")

    extract_synthea.main(fhir)

    assert [p.name for p in out.iterdir()] == ["SYN-99999.json"]
    written = (out / "SYN-99999.json").read_text(encoding="utf-8")
    assert json.loads(written) == extract_patient(bundle, "SYN-99999")
    assert written.endswith("}\n")


def test_main_names_a_selected_patient_it_did_not_find(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(extract_synthea, "EXTRACT_DIR", tmp_path)
    monkeypatch.setattr(extract_synthea, "SELECTION", {"fake-missing": "SYN-99999"})
    with pytest.raises(SystemExit, match="fake-missing"):
        extract_synthea.main(tmp_path)


# ---- The committed extract -----------------------------------------------------------


def _records() -> list[dict[str, object]]:
    return [
        json.loads(p.read_text(encoding="utf-8"))
        for p in sorted(EXTRACT_DIR.glob("*.json"))
    ]


def test_extract_has_the_eight_selected_patients() -> None:
    records = _records()
    assert [r["mrn"] for r in records] == [f"SYN-{n:05}" for n in range(1, 9)]
    assert {str(r["synthea_id"]) for r in records} == set(SELECTION)
    assert {r["sex"] for r in records} == {"female", "male"}


def test_extract_holds_nothing_that_identifies_or_imitates() -> None:
    """Only these fields: no address, identifiers, organizations or practitioners,
    which in Synthea name real places."""
    for record in _records():
        assert set(record) == {
            "mrn", "synthea_id", "full_name", "date_of_birth", "sex",
            "medications", "allergies", "conditions", "labs",
        }  # fmt: skip
        assert not any(c.isdigit() for c in str(record["full_name"]))


def test_extract_medications_are_one_per_name_and_parsed() -> None:
    for record in _records():
        medications = record["medications"]
        assert isinstance(medications, list) and len(medications) >= 3
        names = [m["name"] for m in medications]
        assert len(names) == len(set(names)), record["mrn"]
        assert all(m["strength"] > 0 and m["unit"] for m in medications)
