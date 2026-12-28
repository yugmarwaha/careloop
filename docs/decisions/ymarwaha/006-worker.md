# 006: The worker claims each document once and always ends it Done or Failed

- **Date:** 2026-11-24
- **Status:** Accepted
- **Checkpoint:** YT4CP2

## Context
Reading takes 10 to 60 seconds, so it runs in an RQ worker. A document must never get stuck, and the user must see why a reading failed without seeing internals (`docs/specs/documents.md`, Done when).

## Decision
- `run_reading` claims the document with one `UPDATE … WHERE status = 'queued'`; a second job for it finds nothing to do.
- Any exception ends the document as Failed, with a sentence that names the file, says what happened and says the file is kept. The technical reason goes to the log.
- An RQ `on_failure` callback marks a document Failed if the job itself crashed.
- The read step adds facts to the session but does not commit, so a failure leaves no partial facts.

## Rejected
- **Read the status, then write Reading.** Two jobs from a double Retry could both read the document.
- **Store `str(ModelError)` as the reason.** It holds HTTP codes and internal text.
- **Let RQ's own failed-job list be the record.** The user would see Reading forever.

## Consequences
A worker killed outright (out of memory, a container restart) can still leave a document Reading; the Retry endpoint (YT4CP5) should also accept documents stuck in Reading longer than the job timeout.
