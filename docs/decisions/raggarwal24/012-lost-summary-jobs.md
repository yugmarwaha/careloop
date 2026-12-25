# 012: A summary whose job was lost is failed by the next read

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** RT9CP3 (a gap found in the submission check)

## Context
A summary attempt is Generating until the worker ends it as Ready or Failed (`003`). RQ calls `mark_failed_if_stuck` when the job fails, but a worker killed mid-job (out of memory, a container or VM restart) or a job lost from Redis calls nothing. The attempt then stayed Generating forever. `POST /patients/{id}/summaries` already let a new attempt start after the 10-minute job timeout, but the Summary tab never offered one: it disables **Generate** and polls every 2 seconds while the attempt reads as Generating, and the patient list said "Writing…". A VM restart during the expo demo would leave that patient's summary stuck.

## Decision
- `summary.fail_lost_attempts(db, patient_id)` fails every attempt of the patient still Generating more than `JOB_TIMEOUT_SECONDS` after it was asked for, in one `UPDATE`, with the reason "The summary could not be made. It was still not written after 10 minutes. The last summary is unchanged. Try Generate again."
- `newest_attempts` calls it, and every reader goes through `newest_attempts`: `GET /patients/{id}/summary`, the patient list's `summary_status`, and `generate_summary`. The Summary tab needs no change: a Failed attempt already stops the polling and shows **Generate again**.
- `generate_summary` now checks only whether the newest attempt is Generating, and its own copy of the timeout rule is gone.
- `run_writing` clears `failure_reason` when it ends an attempt Ready, for a worker that was still writing when a read failed it.

## Rejected
- **Working out the status on read without storing it.** Each of the three readers would have to apply the rule and build the reason itself, the way `generate_summary` already did, and the row would stay Generating. One `UPDATE` in one function keeps the rule in one place, and the frontend sees what it already handles.
- **A periodic sweep (an RQ scheduler or cron).** It needs another process to run and to watch. A read is the only time anyone can see the attempt, so failing it then is enough.
- **Counting from when the job started.** There is no started time stored, and an attempt that waited 10 minutes in the queue is late enough to show as Failed. `generate_summary` already counted from the request.
- **A shorter timeout for summaries.** One model call with three retries fits well within 10 minutes, but a summary can queue behind documents on the same worker. A shorter one would fail attempts that are only waiting.

## Consequences
A GET can now write: the first read after the timeout commits the change. A worker that picks up an attempt after a read failed it skips it (`run_writing` writes only Generating attempts), so the clinician must ask again. A worker that was mid-write still finishes it as Ready, so a Failed attempt can turn Ready at its end; the newest Ready summary is shown either way. Documents still recover only through **Retry**, which already accepts one stuck past the timeout (`ymarwaha/009`).
