"""The shared `Fact` schema: the one home for what a fact is.

The team agreed on this schema (YT4CP3). The `facts` table and the API are built from it.

Two layers, so the model never sees fields that only the app sets:

- `Extraction` (and `ScannedExtraction` for images) is what the model returns for one
  document. It is sent to the model as the response schema through `app.model_client`.
- `ExtractionRun`, `DocumentPage` and `Fact` are what the app stores.

How the table follows from `Fact`, so a field change is one edit here: each top-level
scalar field becomes a column, and each nested model (`extracted`, `correction`) becomes
a JSONB column. The columns are the ones queries filter on; the JSONB holds the rest.

The model reports values as written ("BID", "tablet"). Code turns them into comparable
values (`times_per_day`, `Unit`), because arithmetic and lookups belong in code.
"""

import re
from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, Field


class FactKind(StrEnum):
    medication = "medication"
    allergy = "allergy"
    diagnosis = "diagnosis"
    lab_result = "lab_result"


class Unit(StrEnum):
    """The units the conflict rules can compare (mg against mcg)."""

    mg = "mg"
    mcg = "mcg"
    g = "g"
    mL = "mL"
    units = "units"  # insulin
    percent = "%"
    mmol_L = "mmol/L"
    mg_dL = "mg/dL"


_UNIT_SPELLINGS = {
    "mg": Unit.mg, "milligram": Unit.mg, "milligrams": Unit.mg,
    "mcg": Unit.mcg, "µg": Unit.mcg, "\u03bcg": Unit.mcg, "ug": Unit.mcg,
    "microgram": Unit.mcg, "micrograms": Unit.mcg,
    "g": Unit.g, "gram": Unit.g, "grams": Unit.g,
    "ml": Unit.mL, "milliliter": Unit.mL, "milliliters": Unit.mL,
    "units": Unit.units, "unit": Unit.units, "u": Unit.units, "iu": Unit.units,
    "%": Unit.percent, "percent": Unit.percent,
    "mmol/l": Unit.mmol_L,
    "mg/dl": Unit.mg_dL,
}  # fmt: skip
# "µg" above is the micro sign; "\u03bcg" is the Greek letter mu, which looks the same and
# which some documents use instead.


def parse_unit(text: str | None) -> Unit | None:
    """The `Unit` for a unit as written, or None when it is missing or not comparable
    (such as "tablet"). The text the model wrote is kept either way."""
    if text is None:
        return None
    return _UNIT_SPELLINGS.get(text.strip().lower())


# How often a frequency, as written, means per day, for rule C1. Keys are lowercase with
# spaces squeezed. "As needed" and anything unknown give None: no fixed count to compare.
_FREQUENCY_PER_DAY = {
    **dict.fromkeys(["once daily", "daily", "once a day", "every day", "qd", "od", "q24h",
                     "at night", "nightly", "at bedtime", "qhs", "every morning", "qam",
                     "in the morning", "every evening"], 1.0),
    **dict.fromkeys(["twice daily", "twice a day", "two times daily", "two times a day",
                     "bid", "b.i.d.", "q12h", "every 12 hours"], 2.0),
    **dict.fromkeys(["three times daily", "three times a day", "tid", "t.i.d.", "q8h",
                     "every 8 hours"], 3.0),
    **dict.fromkeys(["four times daily", "four times a day", "qid", "q.i.d.", "q6h",
                     "every 6 hours"], 4.0),
    **dict.fromkeys(["every 4 hours", "q4h"], 6.0),
    **dict.fromkeys(["every other day", "qod"], 0.5),
    **dict.fromkeys(["weekly", "once weekly", "once a week", "every week"], 1 / 7),
}


# How long a course lasts, which the model sometimes keeps on the frequency ("three times
# daily for 10 days"). It does not change how often a dose is taken.
_COURSE_LENGTH = re.compile(r" for \w+ (day|week|month)s?$")


def parse_frequency(text: str | None) -> float | None:
    """Doses per day for a frequency as written ("BID" -> 2.0, "BID for 10 days" -> 2.0),
    or None when it is missing, "as needed", or a spelling not listed. The text the model
    wrote is kept."""
    if text is None:
        return None
    return _FREQUENCY_PER_DAY.get(_COURSE_LENGTH.sub("", " ".join(text.lower().split())))


# Route spellings that mean the same route, for rule C1 and the extraction scorer. The model
# writes the route as the document does ("by mouth", "mouth", "PO"); keys are lowercase
# with spaces squeezed and a leading "by" removed.
_ROUTES = {
    **dict.fromkeys(["oral", "orally", "mouth", "po", "p.o."], "oral"),
    **dict.fromkeys(["intravenous", "intravenously", "iv"], "intravenous"),
    **dict.fromkeys(["subcutaneous", "subcutaneously", "sc", "subq", "sq"], "subcutaneous"),
    **dict.fromkeys(["intramuscular", "intramuscularly", "im"], "intramuscular"),
}


def parse_route(text: str | None) -> str | None:
    """The route as one comparable word ("by mouth" -> "oral"), or None when it is
    missing. A route not listed comes back lowercased with spaces squeezed, so two
    spellings of it compare equal only when they are written alike."""
    if text is None:
        return None
    route = " ".join(text.lower().split())
    route = route.removeprefix("by ")
    return _ROUTES.get(route, route) or None


# Milligrams in one of each mass unit, so doses compare across g, mg and mcg.
_MG_PER_UNIT = {Unit.g: 1000.0, Unit.mg: 1.0, Unit.mcg: 0.001}


def comparable_dose(dose: float | None, unit: Unit | None) -> tuple[float, Unit] | None:
    """A dose as an amount and unit that compare as values, for rule C1: g, mg and mcg
    become mg (0.075 mg and 75 mcg are both 0.075 mg), and any other unit stays as it
    is, so mL and units match only the same unit. None when the dose or its unit is
    missing or not comparable, such as "tablet"."""
    if dose is None or unit is None:
        return None
    if unit in _MG_PER_UNIT:
        # Rounded so a conversion's float error never makes two equal doses differ.
        return round(dose * _MG_PER_UNIT[unit], 9), Unit.mg
    return dose, unit


# ---- What the model returns -------------------------------------------------------------


class FactValues(BaseModel):
    """What a fact says. Fields that don't apply to the kind stay empty.

    One flat shape for all four kinds: one table, and one schema for the model.
    A clinician's correction is a `FactValues` too.
    """

    kind: FactKind
    name: str  # "metformin", "penicillin", "type 2 diabetes", "HbA1c"

    # medication: rules C1 (dose, frequency, route) and C3 (stopped, then active)
    dose: float | None = None
    dose_unit_text: str | None = None  # as written: "mg", "tablet"
    frequency: str | None = None  # as written: "BID", "twice daily"
    route: str | None = None  # "oral"
    active: bool | None = None  # False means the document says it was stopped

    # allergy: rule C2
    reaction: str | None = None  # "rash"

    # lab result
    value: float | None = None  # for numeric results: 7.2
    value_text: str | None = None  # as written, for results with no number: "positive"
    value_unit_text: str | None = None  # as written: "%", "mg/dL"

    fact_date: date | None = None  # when it happened, if the document says


class Evidence(BaseModel):
    """Where a fact comes from. Only the model gives this; a correction has none."""

    quote: str  # the exact text; the evidence check looks for it in the page text
    page: int = Field(ge=1)
    # The model's own guess, not a measured probability: show it, never decide with it.
    confidence: float = Field(ge=0, le=1)


class ExtractedFact(FactValues, Evidence):
    """One fact as the model returns it: what it says, and where it comes from."""


def derived_columns(values: FactValues) -> dict[str, float | Unit | None]:
    """The `Fact` columns that code fills from a fact's values, so the conflict rules
    can compare them: doses per day and both units. Reading fills them from the model's
    values, and a review from the values in use after it. Drug-name normalization
    (`normalized_name`, `drug_class`) is separate, because it calls the model."""
    return {
        "times_per_day": parse_frequency(values.frequency),
        "dose_unit": parse_unit(values.dose_unit_text),
        "value_unit": parse_unit(values.value_unit_text),
    }


class Extraction(BaseModel):
    """The model's answer for a PDF. Every field has a default, so the mock model client's
    empty answer (`{}`) is a valid, empty extraction."""

    facts: list[ExtractedFact] = []


class PageText(BaseModel):
    page: int = Field(ge=1)
    text: str


class ScannedExtraction(Extraction):
    """The model's answer for an image. An image has no text layer, so the model also
    transcribes each page for the evidence check and the search."""

    pages: list[PageText] = []


# ---- What the app stores -------------------------------------------------------------


class TextSource(StrEnum):
    """Where a page's text came from. A quote checked against the model's own
    transcription is weaker evidence than one checked against the PDF's text."""

    pdf_text = "pdf_text"  # read by code from the PDF's text layer
    transcription = "transcription"  # written by AI, for images


class DocumentPage(PageText):
    document_id: int
    source: TextSource


class ExtractionRun(BaseModel):
    """One reading of a document. A Retry or a new prompt makes a new run: its facts
    replace the previous run's unreviewed facts, and reviewed facts stay. The evaluation
    compares runs by model and prompt version."""

    id: int
    document_id: int
    model_name: str  # "gpt-6.1-terra"
    prompt_version: str  # "extract-v2"
    created_at: datetime


class FactStatus(StrEnum):
    pending = "pending"  # waiting for a clinician
    unverified = "unverified"  # the quote is not in the page text
    approved = "approved"
    corrected = "corrected"
    rejected = "rejected"


class FactCorrection(BaseModel):
    values: FactValues  # the clinician's values; the model's stay in `Fact.extracted`
    note: str | None = None
    corrected_by: int  # user id
    corrected_at: datetime


class Fact(BaseModel):
    """A stored fact. The model's answer is kept unedited in `extracted`."""

    id: int | None = None  # None until the database assigns it
    run_id: int
    document_id: int
    patient_id: int  # every query filters by patient
    status: FactStatus = FactStatus.pending

    # Filled in by code after extraction, from `current()`.
    times_per_day: float | None = None  # from `frequency`: "BID" -> 2.0, for rule C1
    dose_unit: Unit | None = None  # parse_unit(dose_unit_text)
    value_unit: Unit | None = None  # parse_unit(value_unit_text)
    normalized_name: str | None = None  # normalization: "Glucophage" -> "metformin"
    drug_class: str | None = None  # normalization: "amoxicillin" -> "penicillins", C2

    extracted: ExtractedFact  # JSONB
    correction: FactCorrection | None = None  # JSONB; set when status is "corrected"
    # Why the fact is Unverified, in plain words for the clinician: each problem
    # `validation.check_fact` found, and the evidence check's, if the quote is not on
    # its page. Empty for a fact that passed every check. JSONB.
    problems: list[str] = []

    def current(self) -> FactValues:
        """The values to use downstream: the correction if there is one, else the model's."""
        return self.correction.values if self.correction else self.extracted

    @property
    def stored_id(self) -> int:
        """The id of a fact read from the database. A fact not saved yet has none, and
        code that needs one has a bug, so this raises rather than going on with None.
        An explicit check, not `assert`, which `python -O` removes (bandit B101)."""
        if self.id is None:
            raise ValueError("This fact is not stored yet, so it has no id.")
        return self.id
