# 012: Record Gemini's answers by running `read_document` itself

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT5CP1

## Context

Unit tests replay model answers through `FakeBackend`, and so far every answer was a perfect one built from the labels (`011`). A perfect answer never tests what Gemini really does: a unit spelt another way, a quote with a changed space, a fact it misses. DT5CP1 records Gemini's real answer for each of the 24 synthetic documents, once, so tests can replay it with no credentials (requirements.md, T5).

## Decision

`backend/tests/model_responses/record.py` reads each document with `reading.read_document`, the worker's own step, in an in-memory SQLite database that it throws away. Its model client wraps `VertexBackend` in a `RecordingBackend` that keeps the raw text of the answer, and the file type comes from `uploads.detect_type`, as an upload's does. So the task, the schema, the attachment and the image-or-PDF choice are the worker's, not a copy. A reading that fails, after the client's retries or on an answer that does not validate, saves nothing; the run goes on and exits 1 with the `--only` command to retry those. Each recording names the model, the `PROMPT_VERSION` it answered and the SHA-256 of the file it read.

## Rejected

- **Call `ModelClient.generate` with `TASK`, `SCAN_TASK` and the schemas copied from `reading.py`.** It would record a prompt that drifts from the worker's the first time one of them changes.
- **Pick the file type from the extension.** An upload's type comes from its content, and a scan saved as `.jpg` would then be sent as something the worker never sends.
- **Record in CI, or have `MODEL_PROVIDER=mock` replay recordings in the app.** CI has no Google credentials, by design, and the app's mock exists to run without a model, not to imitate one.
- **Save the raw text as a string.** Validation parses the text anyway, so the parsed answer replays the same and a re-recording diffs field by field.

## Consequences

A recording goes stale when the prompt or its document changes, so whoever bumps `PROMPT_VERSION` re-records every document, and whoever changes a document re-records it, in the same merge request; a test fails until they do. Re-recording costs 24 Gemini calls. A failed recording leaves the old file in place, so a run with failures must be finished before anything is committed.
