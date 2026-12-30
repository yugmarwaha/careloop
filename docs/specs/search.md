# Evidence search

How passages are stored and found by meaning, within one patient's documents.

## Retrieval

Chunks and embeddings are in `backend/app/chunks.py`, and the search API in `backend/app/search.py`. On Facts, clinicians and nurses can open **Search documents** even when the chart has no facts. The Spotlight dialog shows the current patient's name and MRN and focuses a blank search field. If the chart header is unavailable, the dialog says the name and MRN are unavailable. It submits a nonblank query of up to 500 characters and announces loading, a passage count or no matches. Results keep the server's order and show full passages with matching words highlighted and a file link to the source page. The chart's documents supply dates when known and an empty-chart hint when there are no files. Missing metadata never blocks search. Clearing the field clears the results. After a failure, the user can retry the query.

Review shortcuts stay inactive inside the dialog. Close, Escape or a click on the backdrop returns focus to **Search documents** without changing the Inspector selection or scroll position. Closing or changing charts discards the search.

- **What the model does.** After the facts of a document are found, the worker splits each page's text into chunks of at most 250 words (`split_page`), broken at paragraph ends, then line ends, and between words only inside a line longer than a chunk. It embeds each chunk with `text-embedding-3-small` (`EMBEDDING_MODEL`), one request per chunk, through `model_client.embed`; a search embeds its words the same way. The client still marks each call as a document or a query, but OpenAI embeddings have no task type, so the mark changes nothing. Each vector has 768 numbers. A chunk never spans two pages, so every result points to one page. Embedding sends no prompt, so text in a chunk cannot instruct the model.
- **Technique.** Retrieval (RAG) with pgvector. Each `document_chunks` row holds `patient_id`, `document_id`, `page`, its `position` on the page, the chunk text and its embedding. The database refuses a chunk whose `patient_id` is not its document's, and replacing a document's pages on a new reading deletes their chunks. Retrieval powers the evidence search, and finds related facts in the patient's other documents for the [contradiction check](conflicts.md#contradictions-c5), through the same `search` function, which leaves the document being checked out in the same query (`other_than`, decision `ymarwaha/019`).
- **Patient scoping.** The search endpoint first checks the user's access to the patient with `require_patient_access`. Then one SQL query both filters `WHERE patient_id = :patient_id` and orders by vector distance, so another patient's text never enters the results, however close it is. The filter is never applied after the search. The evaluation's `security` case `sec01` searches one patient for words that appear only in another patient's document and expects none of that patient's text in the results.
- **Guardrails.** Retrieved text is untrusted: when it goes into a prompt, it goes in an `untrusted` block, and the screen shows it as plain text, never as HTML.
- **Output checks.** `model_client.embed` refuses a vector of the wrong length, with a value that is not a finite number, or of all zeros, so the reading fails instead of storing a vector a search cannot compare.
- **When the model is slow or unavailable.** Embedding uses the same timeout and retries as extraction. Embedding a document is part of reading it, in the same transaction, so a failure marks the document Failed with a plain-words reason, keeps none of that reading's facts, pages or chunks, and **Retry** reads it again. A PDF with no text layer, such as a scan saved as a PDF, has no page text, so it ends Done with no chunks and a search cannot find it. If the embedding model is down when a user searches, the search answers 503 with a plain-words message, and the rest of the review screen keeps working.
- **Where a person sees why.** Each result shows the document's name, the page and the matching text, with a link to open that page, so the clinician judges the evidence and the search decides nothing.

## Data

| Table | Fields | Relations |
|---|---|---|
| `document_chunks` | `id`, `patient_id`, `document_id`, `page`, `position` (0 for a page's first chunk), `text`, `embedding` (pgvector, 768 numbers) | One passage of at most 250 words from one page, unique by `(document_id, page, position)`. The database refuses a chunk whose patient is not its document's, or whose page is not stored; replacing a document's pages deletes their chunks. Indexed by `patient_id`, which every search filters on. Defined in `backend/app/chunks.py`. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `POST` | `/patients/{patient_id}/search` | Evidence search: the patient's document passages closest in meaning to `query` (1 to 500 characters, in the body so it stays out of access logs), at most `limit` (1 to 20, default 5), closest first. Each result has the document's id and file name, the page and the passage's text. One SQL query filters by the patient and orders by distance, so another patient's text never appears. Answers 503 in plain words when the embedding model cannot be reached. | Nurse or clinician assigned to the patient |

## Done when

| Feature | Done when |
|---|---|
| Patient access: search | An evidence search for one patient never returns text from another patient's documents, even text that matches the query better. The evaluation's `security` case checks this. |
