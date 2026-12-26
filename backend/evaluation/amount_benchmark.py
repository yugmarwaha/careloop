"""Targeted synthetic regression set for quoted amounts, independent of model quality."""

from datetime import date

from app.facts import ExtractedFact, FactKind
from app.validation import check_fact

# quote, claimed amount, claimed unit, supported
CASES = [
    ("Drug A 50 mcg and Drug B 5 mg", 50, "mg", False),
    ("Drug A 5 mg in 10 mL", 10, "mg", False),
    ("Drug A 1 tablet of 25 mg", 1, "mg", False),
    ("Drug A 5 mg every 12 hours", 12, "mg", False),
    ("Drug A 50 mcg and Drug B 5 mg", 50, "mcg", True),
    ("Drug A 5 mg in 10 mL", 5, "mg", True),
    ("Drug A 1,000mg", 1000, "mg", True),
    ("Drug A .5 milligrams", 0.5, "mg", True),
    ("Drug A 10 IU", 10, "units", True),
    ("Drug A 50 µg", 50, "mcg", True),
]


def main() -> None:
    missed = false_alarms = 0
    for quote, dose, unit, supported in CASES:
        fact = ExtractedFact(kind=FactKind.medication, name="Drug A", dose=dose,
                             dose_unit_text=unit, quote=quote, page=1, confidence=1)
        flagged = bool(check_fact(fact, page_count=1, today=date(2026, 12, 26)))
        missed += int(not supported and not flagged)
        false_alarms += int(supported and flagged)
    print(f"{len(CASES)} examples: {missed} missed mismatches, {false_alarms} false alarms")
    if missed or false_alarms:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
