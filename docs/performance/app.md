# App

Choices in the app that bound how much work one request or one screen does. None of them has been timed under load yet; each says what it bounds, so a later measurement knows what to check.

## Requests answer at once; slow work runs in the worker

| What | Bound | Where | Record |
|---|---|---|---|
| Reading a document takes the model tens of seconds (10 to 60 s, measured with Gemini before the switch to OpenAI), so the upload request only stores the file and queues it. | The upload answers before reading starts. | `app/documents.py`, `app/queue.py` | [`ymarwaha/006`](../decisions/ymarwaha/006-worker.md) |
| Each model call has a 60 s timeout and at most 3 retries, after 1, 2 and 4 s. | One document holds the worker for at most about 4 minutes of model time. | `app/model_client.py` | [`ymarwaha/001`](../decisions/ymarwaha/001-model-client.md) |
| A reading job is stopped after 10 minutes. | A stuck job frees the worker; Retry can then requeue the document. | `app/queue.py` (`JOB_TIMEOUT_SECONDS`) | [`ymarwaha/006`](../decisions/ymarwaha/006-worker.md) |

## Uploads

| What | Bound | Where | Record |
|---|---|---|---|
| nginx refuses request bodies over 11 MB. | No request larger than that reaches the API. | `frontend/nginx.conf` | [`ymarwaha/009`](../decisions/ymarwaha/009-document-api.md) |
| The API reads at most one byte past 10 MB of a file. | An oversized file is never held in memory whole. | `app/uploads.py` | [`ymarwaha/009`](../decisions/ymarwaha/009-document-api.md) |
| Each user may upload 50 documents in any 24 hours. | Caps the model calls one account can cause. | `app/documents.py`, `UPLOAD_LIMIT_PER_DAY` | [`ymarwaha/009`](../decisions/ymarwaha/009-document-api.md) |

## Screens

| What | Bound | Where | Record |
|---|---|---|---|
| The Documents tab reloads its list every 2 s, and only while a document is Queued or Reading. | No requests while nothing moves; at most one every 2 s while something does. | `frontend/src/pages/DocumentsPage.tsx` (`POLL_MS`) | [`ymarwaha/010`](../decisions/ymarwaha/010-document-status-polling.md) |

## Queries

| What | Bound | Where |
|---|---|---|
| The document list fetches each document with its uploader's name and fact count. | One query, whatever the number of documents. | `app/documents.py` (`_documents_out`) |
| The timeline fetches the accepted facts, the waiting counts and the documents. | Three queries, whatever the number of documents. | `app/timeline.py` |
| A request's session check joins the session and its user. | One query per request. | `app/auth.py` (`user_for_token`) |

## Deliberately slow

Password checks use Argon2id, which is slow on purpose, so a stolen password table is slow to crack. Each sign-in costs one hash, including for an unknown email, so the answer time does not tell which emails exist ([`sbhargava24/004`](../decisions/sbhargava24/004-sign-in-and-access.md)).

## Measure it

Nothing here has been load-tested. To time one request against the local stack:

```bash
curl -s -o /dev/null -w '%{time_total}s\n' http://localhost:8080/api/health
```

A signed-in request needs the session cookie: copy `careloop_session` from the browser and add `-b "careloop_session=<value>"`.

## 2026-12-26 – Document worker database overhead

From `backend/`, run `.venv/bin/python -m evaluation.worker_benchmark`.
For the baseline, run the same harness with the worker from `7b7f281`.
The harness uses in-memory SQLite, a fresh session per job and a no-op reader.
It excludes file parsing, model calls, Redis, network and queue time.

| 500 synthetic jobs per pass | SQL statements before → after | Local p95 before → after |
|---|---:|---:|
| Queued | 2,000 → 1,000 | 0.610 → 0.320 ms |
| Duplicate | 1,000 → 500 | 0.341 → 0.204 ms |

The conditional UPDATE returns the document, eliminating the lookup and refresh.
A duplicate returns no row and exits immediately. Timings vary by machine.
In a separate PostgreSQL 16 check, eight concurrent sessions claimed the same
synthetic document. Exactly one ran the reader and a late failure callback
left it Done. The callback locks a still-Reading row before marking it Failed.
It depends on RQ invoking it and cannot distinguish different attempts of the same document.

Filter RQ logs for `document_read` to group outcomes and elapsed milliseconds.
A crash recovery event has no elapsed time. These fields contain no patient text.
