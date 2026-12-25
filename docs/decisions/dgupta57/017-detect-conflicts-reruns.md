# 017: One `detect_conflicts` that works out the whole set and can run again at any time

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT3CP2

## Context

A patient's conflicts change when a document is read and when a clinician corrects or rejects a fact: a correction can remove a C1 or add one, and a rejection removes the fact from the rules. A clinician's resolution or dismissal has to survive all of that.

## Decision

`detect_conflicts(session, patient_id)` locks the patient's row, works out the patient's full set of conflicts from its facts, and reconciles it with what is stored. A new conflict is inserted as open; a stored open one found again gets its reasons updated; a stored open one not found again is deleted; resolved and dismissed ones are never touched. It adds to the caller's session and never commits, so the worker calls it in the commit that stores a document's facts, and the review calls it in the transaction of the review. It never calls the model.

## Rejected

- **Check only the new document's facts against the rest.** A correction or rejection would never remove a conflict, and there would be a second code path for reviews.
- **Delete every conflict and insert the new set.** Resolutions, notes and ids would be lost on every run.
- **Keep an open conflict whose cause is gone and mark it outdated.** The clinician would have to dismiss conflicts that no longer exist.
- **Run it as a queued job after each review.** The conflicts screen would show the old set until the job ran.
- **Reopen a resolved conflict when its reasons change.** The clinician already decided about that pair; a changed value shows on the fact review screen and in the audit log.

## Consequences

Running it twice gives the same result, so tests and the worker can call it freely, and the unique key (`013`) backs this up. Each review reads the patient's facts again, a few dozen rows. Because the patient row is locked, a review waits while the worker finishes that patient's reading, which takes no model call by then.
