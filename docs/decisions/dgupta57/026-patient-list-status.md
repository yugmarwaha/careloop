# 026: Each patient row carries its open-conflict count and one summary status, each defined in its own module

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** DT4CP9

## Context

The patient list (mock-up 2) shows, for each patient, how many possible conflicts are open and the state of their summary ("Up to date", "Out of date", "None yet"). The spec had already named the fields: `open_conflict_count`, and `summary_status` with five values (none, generating, ready, out_of_date, failed). Three questions were left: where each value is worked out, what to show when a newer attempt failed over a good summary, and what working out "out of date" costs for a whole list.

## Decision

- **`conflicts.open_count(patient_id)`** is the count of a patient's open conflicts, as a correlated subquery. `patients._patients_query` adds it beside `waiting_count`, so the rows are still one query. What "open" means lives in the conflicts module only.
- **`summary.summary_status(db, patient_id)`** folds the newest attempt and the newest Ready summary into one word:
  - `generating` while the newest attempt is being written;
  - otherwise, when a Ready summary exists, `out_of_date` if `out_of_date_reasons` gives a reason, else `ready`;
  - `failed` when no attempt was ever Ready;
  - `none` before the first attempt.
- **A failed retry over a Ready summary shows that summary's status, not `failed`.** The Summary tab still shows the Ready summary, with the failure above it, so the list says what a clinician would find there. A retry still being written shows `generating`.
- **The type is `SummaryState`**, a `Literal` in `summary.py`, kept apart from `SummaryStatus`, which is one attempt's status and has no `none` or `out_of_date`.
- **`newest_attempts`** is the one query pair for the newest attempt and the newest Ready summary. `GET /patients/{id}/summary` and `summary_status` both use it, so the list and the Summary tab cannot disagree.
- **Both fields are on `PatientOut`**, so `GET /patients/{id}` returns them too, and a create answers with them.

## Rejected

- **A stored `out_of_date` flag on the summary, set by every review and upload.** Every module that changes a fact or adds a document would have to remember to set it. `summary.py` chose to work it out on each read for that reason, and the list reuses that function rather than starting a second rule.
- **Working out the summary status in SQL for the whole list.** "Out of date" compares a hash of the accepted facts' current values, which is Python (`facts_hash`). Doing it in SQL would copy that rule.
- **`failed` whenever the newest attempt failed.** The list would say Failed while the Summary tab shows a good summary under the failure, and the patient would look as if they had none.
- **Counting open conflicts in Python after loading them.** It loads every conflict of every patient, when a correlated count is one more column in the query that already runs.

## Consequences

`summary_status` runs a few queries per patient after the rows (the two newest attempts, the newest document and the accepted facts). That is cheap for the handful of patients a nurse or clinician is assigned to, but it was not measured. With hundreds of patients per user it would be the first thing to change, for example by storing the hash of the accepted facts on the patient. A new status needs one branch in `summary_status` and one label on the screen.
