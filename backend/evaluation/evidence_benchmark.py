"""Offline paired evaluation of the evidence checks used during document reading."""

import json
from datetime import date

from app.config import REPO_ROOT
from app.facts import ExtractedFact, FactStatus
from app.reading import _checked
from app.tables import Document


def main() -> None:
    rows = (REPO_ROOT / "eval" / "evidence.jsonl").read_text().splitlines()
    missed = false_alarms = 0
    document = Document(id=1, patient_id=1)
    for line in rows:
        row = json.loads(line)
        for side in ("supported", "unsupported"):
            claim = ExtractedFact(kind=row["kind"], quote=row["quote"], page=1,
                                  confidence=1, **row[side])
            fact = _checked(claim, 1, document, {1: claim.quote}, date(2026, 12, 26))
            flagged = fact.status is FactStatus.unverified
            missed += int(side == "unsupported" and not flagged)
            false_alarms += int(side == "supported" and flagged)
    print(f"{missed}/{len(rows)} unsupported findings missed, "
          f"{false_alarms}/{len(rows)} valid controls flagged")
    if len(rows) != 30 or missed > 1 or false_alarms:
        raise SystemExit("The frozen evidence benchmark changed or regressed.")


if __name__ == "__main__":
    main()
