# 013: Reading stores every fact, checked, with why it is Unverified

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** YT4CP6

## Context
The worker had to turn an uploaded PDF or image into facts the clinician can review: one Gemini call per document, its answer checked before anything is stored, the page text kept for the evidence check and search, and a plain reason when it fails. Record 004 already decided that code reads a PDF's text and Gemini transcribes only images.

## Decision
- `app/reading.py` is the read step. It adds a run, the pages and the facts to the worker's session and never commits, so the worker's one commit keeps a failed reading from leaving anything behind.
- A PDF's page text comes from pypdf, the same library the synthetic labels were checked against. An image's comes from Gemini's transcription, in the same call (`ScannedDocumentFacts`).
- Every fact Gemini returns is stored. One that fails `check_fact` is stored as Unverified, with the problems in plain words in the new `facts.problems` column, so the review screen can say why. The evidence check (RT4CP5) adds its reason to the same list.
- `parse_frequency` turns a frequency as written into doses per day, and `derived_columns` fills the comparable columns from one place, for reading and for a review. This replaces the placeholder in `fact_review` that cleared `times_per_day`.
- Gemini also returns the document's type and date. They fill in only what the nurse left unknown; a date in the future is ignored.
- A damaged or password-protected PDF fails with a reason that asks for a copy that opens, because Retry would read the same file.

## Rejected
- **Drop facts that fail a check.** The clinician would never see what Gemini misread, and the evaluation could not count it.
- **One `problems` string, or a boolean.** A fact can fail several checks, and the review screen shows each one.
- **Ask the nurse for the document type every time.** The upload form has "Detect automatically", and Gemini reads the type with the facts at no extra cost.
- **OCR for images.** A second system to run and tune; Gemini reads images directly and its transcription is in the same answer.
- **Parse frequencies in the conflict rules.** C1 is Devansh's; the same comparable value is needed by reading, review and any later rule, so it lives beside `parse_unit`.

## Consequences
- Checked against real Gemini 3.5 Flash-Lite on two synthetic documents: SYN-00007's discharge summary (8 of 8 facts, every quote on its page, the hidden injection had no effect, lisinopril stayed 10 mg) and SYN-00003's scanned discharge summary (12 of 12, every quote in its own transcription). The type and date were right on both.
- With `MODEL_PROVIDER=mock`, the fake model answers with no facts, so a document is Done with 0 facts. Devansh's recorded responses (DT5CP1) can replace that for tests and demos.
- A Retry of a Failed document makes a new run; since a failed reading stored nothing, there are no earlier facts to replace yet. Re-reading a Done document would need that rule.
- Changing `TASK`, `SCAN_TASK` or the answer schema means a new `PROMPT_VERSION`.
