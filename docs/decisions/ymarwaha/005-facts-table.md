# 005: The facts table follows Fact, and the database checks the patient

- **Date:** 2026-11-24
- **Status:** Accepted
- **Checkpoint:** YT4CP3, YT4CP11

## Context
The `facts` table has to stay in step with `Fact` (`004`), and every access check filters facts by `patient_id`.

## Decision
- Each top-level scalar field of `Fact` is a column; each nested model (`extracted`, `correction`) is a JSONB column. `test_tables.py` fails if the two drift apart. Callers use `FactRow.to_fact()` and `from_fact()`, never the JSONB directly.
- Composite foreign keys make `(document_id, patient_id)` match the document's patient, and `(run_id, document_id)` match the run's document.
- Enums are stored as VARCHAR; the Pydantic models reject unknown values.
- `Fact.id` is optional; the database assigns it.

## Rejected
- **A column for every field.** The table would repeat `Fact`, so a field change would be two edits.
- **Trusting application code to set the right `patient_id`.** One bug would show a fact to another patient's staff; the database now refuses it.
- **Native PostgreSQL enums.** Adding a value would need an `ALTER TYPE` migration.

## Consequences
Filtering by kind needs a JSONB query or Python; fine at our scale. The `patients` table moved from Devansh to Yug so these tables did not wait on it.
