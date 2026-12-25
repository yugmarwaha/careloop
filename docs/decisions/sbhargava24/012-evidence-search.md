# 012: Evidence search as one patient-filtered query, asked by POST

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** ST4CP9

## Context
The fact review screen needs a search over one patient's document chunks (`ST4CP7`), so a clinician can find the passage behind a fact or a related one in another document. A search must never return another patient's text (threats R1 and R2), the question a clinician types is clinical content, and the unit tests run on SQLite, which has no pgvector.

## Decision
- **One function, one query.** `app/search.py` has `search(db, patient_id, query, client, limit)`, and its SQL comes only from `search_statement`, which filters `WHERE patient_id = ...` and orders by cosine distance in the same statement, then by chunk id for ties. Callers never filter afterwards, and the contradiction check (`YT4CP9`) should call the same function.
- **Cosine distance, exact.** `<=>` compares direction only. No vector index, as decision 009 says: the planner uses the `patient_id` index and sorts that patient's chunks, checked with `EXPLAIN` on PostgreSQL 16 with pgvector.
- **`POST /patients/{patient_id}/search`** with `{"query", "limit"}` in the body. The query is 1 to 500 characters after trimming, and `limit` is 1 to 20, 5 by default. Each result has the document id, file name, page and chunk text. Access is checked (`require_patient_access`) before the query is embedded.
- **No similarity cut-off.** The closest chunks come back even when none is close; the clinician judges them, and the search decides nothing.
- **503 in plain words** when the query cannot be embedded, whether the model is down or not configured.
- **SQLite stands in for pgvector in the tests.** `tests/conftest.py` compiles `<=>` as a `cosine_distance` function it registers on SQLite, so the tests run the search's real query, filter and order included. One test checks the SQL PostgreSQL gets.

## Rejected
- **`GET /patients/{patient_id}/search?q=...`.** The question would sit in the URL, so nginx's and uvicorn's access logs, and the browser history, would keep clinical text. A body is not logged.
- **A minimum similarity.** A cut-off tuned on the offline fake would mean nothing for `gemini-embedding-001`, and hiding a weak match hides evidence the clinician may still want.
- **Searching every patient and filtering in Python.** The other patient's text would reach the app, and a caller that forgot the filter would leak it (R2).
- **A PostgreSQL service in the `backend-tests` job.** It would slow every pipeline and need a second set of fixtures; the SQL difference is one operator, and the evaluation's search case runs on PostgreSQL.
- **Showing a score.** A cosine number means little to a clinician, and the order already says which is closest.

## Consequences
- The search panel, `frontend/src/pages/EvidenceSearch.tsx`, sits under the facts table on the fact review screen (`RT4CP6`), so the clinician searches beside the facts the passages back.
- A document whose chunks could not be made (a PDF with no text layer) cannot be found, as decision 009 says.
- If one patient's chunks grow to thousands, add the vector index decision 009 describes and recheck that the patient filter still returns `limit` results.
