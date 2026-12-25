# 014: The database allows one Generating summary per patient

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** RT9CP3 (a gap found in the submission check)

## Context
`003` says one summary attempt runs at a time per patient. `generate_summary` enforced it by reading first: if the newest attempt is Generating, answer 409; otherwise insert a new one. Two requests at once, such as a double click that got past the disabled button or two clinicians on the same patient, could both read before either inserted, so both inserted and both were queued: two model calls, two audit entries, and two attempts racing to be the newest. `012` builds on there being one Generating attempt to fail when its job is lost.

## Decision
- A partial unique index, `uq_summaries_one_generating` on `summaries (patient_id) WHERE status = 'generating'`, declared on `Summary` for PostgreSQL and SQLite alike, so the tests run against it.
- `generate_summary` keeps its check, which gives the usual 409 without touching the index. When the insert breaks the index, it rolls back and answers the same 409, "A summary is already being made.", with nothing saved, audited or queued.
- The migration (`f4b8d2e61c93`) first fails every Generating attempt of a patient except the newest, with the reason `fail_lost_attempts` gives a lost job: before `012`, a request could start a new attempt beside an old one stuck past the timeout, so a database may hold several, and the index could not be built over them.

## Rejected
- **Locking the patient row (`SELECT ... FOR UPDATE`) before the check.** It works on PostgreSQL only, so SQLite tests could not show it, and every reader of the patient would wait behind it. The index states the rule once, where no code path can skip it.
- **A unique index on every Generating attempt without the check first.** A plain double click would then reach the database every time and depend on an error to answer; the check answers the common case, and the index covers the race.
- **Disabling the button only.** The frontend already does, but two browsers or a request sent without the frontend are not stopped by it.

## Consequences
`012` and this record work together: an attempt whose job was lost is failed on the next read, which is also the read `generate_summary` makes before inserting, so a lost job never blocks a new attempt through the index. The index makes the status column part of a constraint: any future status meaning "still being written" must be added to its `WHERE`.
