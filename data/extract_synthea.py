"""Turn Synthea's FHIR bundles into the trimmed records in `synthea/`.

Run it only to rebuild the extract, with Synthea's output folder as its argument (the
command that makes that folder is in `README.md`). Everything else in `data/` reads the
committed extract, so a fresh clone needs neither Java nor Synthea.

What the extract keeps, and why it is small:

- Only the eight patients in `SELECTION`, chosen by hand for what their records already
  hold (see `README.md`). Each gets a synthetic MRN in selection order.
- The patient's name without Synthea's digits ("Waters156" becomes "Waters"), birth date
  and sex. No address, no identifiers, and no organization or practitioner: Synthea
  names real hospitals and clinics, and CareLoop's documents must not imitate them.
- Active single-ingredient medications, one per generic name (the newest). Combination
  products and devices have no single strength, so they are left out. Synthea sometimes
  keeps two strengths of one drug active; keeping one avoids an unplanned C1 conflict.
- Active allergies, active disorders, and the newest value of each lab in `LABS`, rounded
  to one decimal place.
"""

import json
import re
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

EXTRACT_DIR = Path(__file__).parent / "synthea"

# Synthea patient id -> MRN. Synthea 0857400 with seeds 639 makes these ids again.
SELECTION = {
    "d5a52453-1797-1557-8280-80e85ecab4eb": "SYN-00001",
    "ad4c9c5d-0ed0-7300-3faa-55fa6c5d26bb": "SYN-00002",
    "86d9e9ad-cd2e-b5bb-5042-cd1eef4a5d02": "SYN-00003",
    "e4021e43-686a-4a07-ac8f-eb32e26accef": "SYN-00004",
    "ca735a26-9ec6-440f-0a2a-01219c426b6b": "SYN-00005",
    "c09ad7d7-4b4f-5271-6218-99ba45f8b6af": "SYN-00006",
    "43eab785-dbe5-4765-5632-a970169d4d51": "SYN-00007",
    "f78539ae-69b1-891c-c63a-cb60e256a608": "SYN-00008",
}

# LOINC code -> the name a lab report prints.
LABS = {
    "4548-4": "Hemoglobin A1c",
    "2339-0": "Glucose",
    "38483-4": "Creatinine",
    "2093-3": "Total cholesterol",
    "18262-6": "LDL cholesterol",
    "2085-9": "HDL cholesterol",
    "2571-8": "Triglycerides",
    "33914-3": "eGFR",
    "6298-4": "Potassium",
    "2947-0": "Sodium",
}

_UNITS = {"MG": "mg", "MCG": "mcg", "MG/ML": "mg/mL", "UNT/ML": "units/mL"}
_LAB_UNITS = {"mL/min/{1.73_m2}": "mL/min/1.73m2"}
# A single-ingredient RxNorm name: "24 HR metoprolol succinate 100 MG Extended Release
# Oral Tablet", "Ibuprofen 400 MG Oral Tablet [Ibu]".
_RXNORM = re.compile(
    r"^(?:24 HR )?(?P<name>[A-Za-z][A-Za-z -]*?) (?P<strength>\d+(?:\.\d+)?) "
    r"(?P<unit>" + "|".join(re.escape(u) for u in _UNITS) + r")"
    r"(?: (?P<form>[A-Za-z][A-Za-z -]*?))?(?: \[(?P<brand>[^\]]+)\])?$"
)
# Salt words a clinician leaves out ("lisinopril", not "lisinopril dihydrate").
_SALTS = {"hydrochloride", "succinate", "hyclate", "maleate", "bitartrate", "sodium"}
# Words in the form -> (route, form as a document writes it). First match wins.
_FORMS = [
    ("Extended Release Oral Tablet", "oral", "extended-release tablet"),
    ("Oral Tablet", "oral", "tablet"),
    ("Oral Capsule", "oral", "capsule"),
    ("Oral Solution", "oral", "oral solution"),
    ("Topical Cream", "topical", "cream"),
    ("Injectable", "subcutaneous", "injection"),
]
_PERIODS_PER_DAY = {"h": 24.0, "d": 1.0, "wk": 1 / 7}
# SNOMED's tag after a term: "Cough (finding)", "Mold (organism)".
_SNOMED_TAG = re.compile(r" \((?:finding|disorder|situation|substance|organism)\)$")


def without_tag(term: str) -> str:
    """A SNOMED term without its tag: "Cough (finding)" -> "Cough"."""
    return _SNOMED_TAG.sub("", term)


def clean_name(part: str) -> str:
    """A Synthea name part without its digits: "O'Reilly797" -> "O'Reilly"."""
    return re.sub(r"\d+", "", part)


def parse_medication(text: str) -> dict[str, Any] | None:
    """The generic name, strength, unit, route and form in an RxNorm name, or None for a
    combination product or device, which has no single strength."""
    match = _RXNORM.match(text.strip())
    if match is None:
        return None
    words = [w for w in match["name"].lower().split() if w not in _SALTS]
    form_text = match["form"] or ""
    route, form = next(
        ((r, f) for words_in, r, f in _FORMS if words_in in form_text), (None, None)
    )
    return {
        "name": " ".join(words),
        "strength": float(match["strength"]),
        "unit": _UNITS[match["unit"]],
        "route": route,
        "form": form,
    }


def as_needed(dosage: list[dict[str, Any]] | None) -> bool:
    """Whether a FHIR dosageInstruction says to take the drug only as needed."""
    return bool(dosage and dosage[0].get("asNeededBoolean"))


def times_per_day(dosage: list[dict[str, Any]] | None) -> float | None:
    """Doses a day from a FHIR dosageInstruction, or None when taken as needed or not
    given."""
    if not dosage or dosage[0].get("asNeededBoolean"):
        return None
    repeat = dosage[0].get("timing", {}).get("repeat", {})
    per_day = _PERIODS_PER_DAY.get(repeat.get("periodUnit", ""))
    if per_day is None or not repeat.get("frequency") or not repeat.get("period"):
        return None
    return float(repeat["frequency"]) / float(repeat["period"]) * per_day


def extract_patient(bundle: dict[str, Any], mrn: str) -> dict[str, Any]:
    """The trimmed record for one patient's bundle."""
    patient = next(_resources(bundle, "Patient"))
    name = next(n for n in patient["name"] if n.get("use") == "official")
    return {
        "mrn": mrn,
        "synthea_id": patient["id"],
        "full_name": " ".join(clean_name(p) for p in [*name["given"], name["family"]]),
        "date_of_birth": patient["birthDate"],
        "sex": patient["gender"],
        "medications": _medications(bundle),
        "allergies": _allergies(bundle),
        "conditions": _conditions(bundle),
        "labs": _labs(bundle),
    }


def _resources(bundle: dict[str, Any], kind: str) -> Iterator[dict[str, Any]]:
    return (e["resource"] for e in bundle["entry"] if e["resource"]["resourceType"] == kind)


def _status(resource: dict[str, Any]) -> str | None:
    coding: list[dict[str, str]] = resource.get("clinicalStatus", {}).get("coding", [])
    return coding[0]["code"] if coding else None


def _medications(bundle: dict[str, Any]) -> list[dict[str, Any]]:
    newest: dict[str, dict[str, Any]] = {}
    for request in _resources(bundle, "MedicationRequest"):
        if request["status"] != "active":
            continue
        concept = request["medicationCodeableConcept"]
        parsed = parse_medication(concept["text"])
        if parsed is None:
            continue
        started = request["authoredOn"][:10]
        if parsed["name"] in newest and newest[parsed["name"]]["started"] > started:
            continue
        newest[parsed["name"]] = {
            "rxnorm": concept["coding"][0]["code"],
            "as_written": concept["text"],
            **parsed,
            "as_needed": as_needed(request.get("dosageInstruction")),
            "times_per_day": times_per_day(request.get("dosageInstruction")),
            "started": started,
        }
    return sorted(newest.values(), key=lambda m: m["name"])


def _allergies(bundle: dict[str, Any]) -> list[dict[str, Any]]:
    allergies = []
    for allergy in _resources(bundle, "AllergyIntolerance"):
        substance = allergy["code"]["text"]
        if _status(allergy) != "active" or substance.endswith("(finding)"):
            continue
        manifestations = [
            without_tag(m["text"])
            for reaction in allergy.get("reaction", [])
            for m in reaction.get("manifestation", [])
        ]
        allergies.append({
            "substance": without_tag(substance),
            "category": allergy.get("category", [None])[0],
            "reaction": manifestations[0] if manifestations else None,
        })  # fmt: skip
    return sorted(allergies, key=lambda a: a["substance"])


def _conditions(bundle: dict[str, Any]) -> list[dict[str, Any]]:
    conditions: dict[str, str] = {}
    for condition in _resources(bundle, "Condition"):
        text = condition["code"]["text"]
        if _status(condition) == "active" and text.endswith("(disorder)"):
            name = without_tag(text)
            conditions.setdefault(name, condition["onsetDateTime"][:10])
    return [{"name": n, "onset": d} for n, d in sorted(conditions.items())]


def _labs(bundle: dict[str, Any]) -> list[dict[str, Any]]:
    newest: dict[str, dict[str, Any]] = {}
    for observation in _resources(bundle, "Observation"):
        code = observation["code"]["coding"][0]["code"]
        quantity = observation.get("valueQuantity")
        if code not in LABS or quantity is None:
            continue
        taken = observation["effectiveDateTime"][:10]
        if code in newest and newest[code]["date"] > taken:
            continue
        unit = quantity.get("unit", "")
        newest[code] = {
            "loinc": code,
            "name": LABS[code],
            "value": round(float(quantity["value"]), 1),
            "unit": _LAB_UNITS.get(unit, unit),
            "date": taken,
        }
    return [newest[code] for code in LABS if code in newest]


def main(fhir_dir: Path) -> None:
    found = set()
    for path in sorted(fhir_dir.glob("*.json")):
        bundle = json.loads(path.read_text(encoding="utf-8"))
        if bundle.get("resourceType") != "Bundle":
            continue
        patient_id = next(_resources(bundle, "Patient"), {}).get("id")
        if patient_id not in SELECTION:
            continue
        record = extract_patient(bundle, SELECTION[patient_id])
        out = EXTRACT_DIR / f"{record['mrn']}.json"
        out.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", "utf-8")
        found.add(patient_id)
    if missing := set(SELECTION) - found:
        sys.exit(f"Not in {fhir_dir}: {sorted(missing)}. Check the Synthea command.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python extract_synthea.py <Synthea output>/fhir")
    main(Path(sys.argv[1]))
