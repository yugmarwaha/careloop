# 004: One flat Fact shape, with Gemini's values kept beside the correction

- **Date:** 2026-11-24
- **Status:** Accepted by the team
- **Checkpoint:** YT4CP3

## Context
Extraction, validation, conflicts, review and the summary all pass facts around. The schema had to be agreed once and live in one place (`backend/app/facts.py`).

## Decision
- One flat `ExtractedFact` for all four kinds (medication, allergy, diagnosis, lab result). Fields that don't apply stay empty.
- It is split into `FactValues` (what the fact says) and `Evidence` (quote, page, confidence). A clinician's correction is a `FactValues`, stored beside Gemini's answer; Gemini's values are never edited.
- Gemini reports values as written (`frequency: "BID"`, `dose_unit_text: "tablet"`). Code turns them into comparable values (`times_per_day`, `Unit`).
- Page text for PDFs is read by code from the PDF (built with extraction, YT4CP6). Only images ask Gemini to transcribe pages (`ScannedExtraction`), and each page records where its text came from.
- Each reading is an `ExtractionRun` with the model and prompt version.

## Rejected
- **One schema per kind.** Four tables and four schemas for Gemini; flat is simpler and Gemini follows it reliably.
- **Overwriting Gemini's values with the correction.** The audit log needs both.
- **A correction as a full `ExtractedFact`.** A clinician has no quote, page or confidence to give.
- **Gemini transcribing PDFs.** The evidence check would compare Gemini's quotes with Gemini's own text, which proves nothing, and doubles the output cost.
- **A `Unit` enum in Gemini's schema, with `other`.** "other" throws away the unit Gemini read.
- **Gemini computing `times_per_day`.** Arithmetic belongs in code.

## Consequences
A field change is one edit in `facts.py`. `confidence` is Gemini's own guess: show it, never decide with it. Non-numeric lab results go in `value_text`.
