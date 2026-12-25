# 001: One append-only audit log, written with each action, read in two views

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** RT4CP3

## Context
The proposal promises an audit log of every review action: approving, correcting and rejecting facts, resolving and dismissing conflicts, and generating a summary. The fact, conflict and summary APIs belong to different teammates, so they need one way to record an action. The admin screen (mock-up 8) shows recent audit events, but an admin must never see clinical content.

## Decision
- One table, `audit_log` (`backend/app/audit.py`): the actor, the action, its target, the patient, and `details` (JSONB) for what changed, such as the values before and after a correction and the note.
- Every review action calls `record_audit()`, which adds the entry without committing. The caller commits the action and its entry together, so neither is saved without the other.
- The action's name carries its target type (`fact.corrected` acts on a fact), so a caller cannot pair an action with the wrong kind of target. `AuditAction` values are stored as text, so a new action needs no migration.
- Entries are append-only: the ORM refuses to update or delete an `AuditEntry`. A mistake is fixed by a new action, which gets its own entry.
- Two read views. `GET /patients/{patient_id}/audit` gives staff assigned to the patient the full history, details included. `GET /audit` gives the admin who, which action, which patient and when, without the target or the details.
- Both views page by id (`limit`, `before_id`), newest first. Ids only grow, so a page never repeats or skips an entry.

## Rejected
- **One audit table per feature (`fact_audit`, `conflict_audit`).** The admin screen would have to merge them, and each new feature would add a table and a query.
- **Writing entries in a database trigger.** A trigger cannot see who is signed in, so the actor would still come from the app.
- **Committing inside `record_audit()`.** An action could then fail after its entry was saved, leaving an entry for something that never happened.
- **Showing the admin the same entries as staff.** The details hold clinical values and notes, which the access rules keep from admins.
- **Offset paging (`page=2`).** A new entry shifts every page by one, so a reader repeats or skips entries.

## Consequences
The fact API (RT4CP4), the conflict API (DT4CP6) and summary generation (RT4CP7) each add one `record_audit()` call before their commit. An action type that is not a review action, such as an upload, is one new `AuditAction` value. The append-only rule holds only for code that goes through the ORM; a raw SQL `UPDATE` would get past it, and no code here issues one.
