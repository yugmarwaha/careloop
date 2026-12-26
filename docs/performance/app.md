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

## December 26, 2026 – Reading under concurrent uploads

The RQ worker now imports the reading modules once in the parent, keeping a
fresh child per job. PostgreSQL and model clients still open lazily in the
child. Start it with `python -m app.start_worker` from `backend/`. Run the
Alembic migration before starting workers. Stop old workers before switching
versions so an old callback cannot act on a new attempt.

### Measurement protocol

Local Docker, one RQ worker, PostgreSQL 16, Redis, API and load driver sharing
two CPUs. For each batch, create 16 fresh synthetic patients and assign them
to a new test nurse. Send two copies of the 24 files in `data/documents` to
separate patient groups, with eight simultaneous HTTP upload clients. Both
versions used the same runtime image, schema, file mounts and instrumentation.
For the baseline mount the worker modules from `75e60df` and use the previous
RQ startup path. Alternate versions and let the worker start before timing.

Use the file hash to replay each saved extraction from the test fixtures.
Mock normalization and contradiction responses and use hash embeddings.
Measure from upload request to RQ completion, including queue delay, excluding
browser polling. Throughput is 48 divided by batch wall time. Each p95 is the
46th sorted duration. For each document verify Done, one extraction run, the
expected patient and the full multiset of schema-parsed facts with matching
patient, document and run links. Each batch must produce 324 facts.

### Recovery

The claim records the RQ job ID. A retry clears the old owner. An outdated
attempt cannot commit its findings or mark a new attempt failed. RQ's parent
handles an unexpected child exit, marks the owned document Failed and closes
its database pool before forking again. The existing ten-minute retry window
still covers loss of the entire worker or a database outage during recovery.

In an isolated fault injection we terminated the child after reading but
before commit. Previously the document stayed Reading and the test had to
advance its timestamp past ten minutes before retrying. With the parent
handler, the API reported Failed within 0.07 seconds of observing the crash
marker in one run. No partial results survived. A real HTTP retry plus an
extra queue delivery produced one completed run and the ten expected facts.

### All six batch runs

| Worker | Documents per second | Upload-to-completion p95 (s) |
|---|---|---|
| Baseline | 1.959, 1.729, 0.705 | 23.187, 25.780, 62.871 |
| Preloaded | 9.648, 5.104, 4.400 | 4.577, 8.669, 10.151 |

The run order was new, old, old, new, new, old. All 288 documents and 1,944
facts passed verification. Median throughput rose 2.95× and median batch p95
fell 66%. The last baseline overlapped local checks and was unusually slow.
Even the slowest new batch exceeded twice the fastest old throughput.
The small sample and shared host limit precision. This measures a busy local
queue with recorded extraction responses, not paid inference or production.

| Median of per-batch means | Baseline | Preloaded |
|---|---:|---:|
| Queue wait | 13.36 s | 4.88 s |
| Worker module imports per child | 447 ms | 0.2 ms |
| SQL statement time | 9.8 ms | 13.1 ms |
| PDF parsing averaged across all uploads | 4.2 ms | 5.3 ms |
| Mock model calls | 0.8 ms | 1.8 ms |
| Total child service time | 571 ms | 185 ms |

Import reuse accounts for the gain. SQL and replay calls were slightly slower.
The parent now pays import cost once before it takes jobs. The benchmark
measures a running worker and does not include parent startup.
