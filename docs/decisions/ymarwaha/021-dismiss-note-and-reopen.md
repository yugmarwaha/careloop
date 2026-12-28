# 021: Dismissing a conflict needs a note, and a clinician can reopen a decided one

- **Date:** 2026-12-02
- **Status:** Accepted. Supersedes, in Devansh's `dgupta57/023`, the optional note on dismiss and "a decision is final", and in `dgupta57/025`, sending `null` for a blank dismiss note.
- **Checkpoint:** none; a fix to Devansh's conflicts feature (`DT4CP6`, `DT4CP8`)

## Context

On the Possible conflicts tab, Dismiss needed no note and was final: a second action got 409. So a clinician could dismiss a real C2, an allergy and a medication of the same class, with nothing recorded about why, and nobody could take it back. Devansh's conflict review (`dgupta57/023`) chose a final decision so a decision is never overwritten, and `detect_conflicts` (`dgupta57/017`) leaves decided conflicts alone so a decision survives the rules running again. Any change had to keep both.

## Decision

- **Every conflict action needs a note.** `dismiss` refuses a missing or blank note with 422, "Write in the note why this is not a real conflict.", exactly as `resolve` does with its own words. The note is stored, audited and shown the same way. One private `_change` in `conflict_review.py` now does all three actions, with the plain-words message for each in `_NOTE_NEEDED`.
- **`reopen` puts a resolved or dismissed conflict back to open**, through `POST /conflicts/{conflict_id}/reopen`, with a required note. It has the same route pattern and role check as resolve: an assigned clinician only, so a nurse or admin gets 403 and anyone else 404. Reopening an open conflict gets 409, "This conflict is already open.", because the conflict's state is the reason, as with a second decision.
- **Reopened means open, with no decision on the row.** `reopen` clears `note`, `decided_by` and `decided_at`, so "open" keeps one meaning everywhere: `open_count`, the `?status=open` filter, the decision form and detection need no change. The `conflict.reopened` audit entry keeps the rule, fact ids, reasons and note, and under `undone` the status, note, decider and time it replaced.
- **History comes from the audit log.** Each conflict in the list now has `history`: its decisions and reopenings, oldest first, read from `audit_log` in one more query for the whole list. The card lists the ones before the current decision under "Earlier:". The log is append-only, so nothing a reopening does can lose a decision.
- **Detection and the lock stay as `017` and `023` built them.** `reopen` locks the conflict row through `_visible_conflict`, the same FOR NO KEY UPDATE lock a decision takes, and nothing else, so the lock order (facts, patient, conflicts) still holds. `detect_conflicts` still never touches a decided conflict. After a reopening, the conflict is open like any other: the next run keeps it with fresh reasons if the rules find it again, or deletes it if a correction or rejection removed its cause. A reopened C5 is left alone, as every C5 is. A decision still sticks through every run until a clinician reopens it.
- **On the screen**, the decision form's note is marked required and its hint covers both actions, and Dismiss sends the note as typed, so the backend's 422 explains a blank one on the field, with focus there. A decided card has **Reopen**, which opens a required **Why reopen** field with focus on it; **Cancel** returns focus to **Reopen**. A reopening announces "Reopened: …" and moves focus to the conflict's heading, since the conflict stays where it is with its form back. A 409 reloads the list, as for a decision.

## Rejected

- **Requiring a note only for dismissing a C2.** The note rule would depend on the rule, and a wrong C1 or C5 dismissal is as hard to explain later without one.
- **Keeping dismiss final and adding a confirm dialog.** A dialog asks whether, not why, and still leaves no way back from a mistake.
- **Overwriting a decision with a new one (resolve a dismissed conflict directly).** The row would lose the first decision, and two clinicians could flip a conflict back and forth with no open state between. Reopen makes the change explicit and audited.
- **Keeping the old decision on the row after reopening, or a new `reopened` status.** Every reader of "open" (counts, filters, detection, the form) would need a second case. The audit log already keeps the decision.
- **A `conflict_events` table for the history.** It would copy what the audit log records, and two records of one action can disagree.
- **Running `detect_conflicts` inside reopen, to refresh the reasons at once.** Reopen holds the conflict lock; detection then takes the patient lock, while a running detection holds the patient and waits for that conflict, a deadlock (`dgupta57/023`, Locks). The stored reasons show until the next run, which is what the clinician last saw.
- **Letting nurses reopen.** Reopening is a clinical judgment like resolving, and nurses decide no conflict (`docs/specs/access.md`, Roles).

## Consequences

This changes Devansh's conflicts feature: `dismiss` takes a required `note`, `ConflictOut` gains `history`, and `AuditAction.conflict_reopened` is new (stored as text, so no migration). The access test lists the new route with a dismissed conflict to reopen. A clinician can still dismiss a real conflict with a careless note; CareLoop records who and why and cannot judge it (threat N10). A reopened code-rule conflict whose cause is gone disappears at the next run, as any open one does; its decisions and reopening stay in the audit log.
