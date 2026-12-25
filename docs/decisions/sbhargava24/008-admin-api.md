# 008: One admin module, a guard on its router, and admin changes in the audit log

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** ST4CP6

## Context
An admin adds users, deactivates them, and gives nurses and clinicians access to patients. These are the changes that decide who can read clinical data, so each one needs a record of who made it. The admin must still never see clinical content. Record 007 is the deploy, on another branch; this record takes the next number.

## Decision
- `app/admin.py` holds the four changes (`add_user`, `deactivate_user`, `assign`, `unassign`) and is the only code that makes them. Each saves its change and an audit entry in one commit, through Rishabh's `record_audit` (`raggarwal24` audit log). New `AuditAction` values `user.created`, `user.deactivated`, `user.assigned` and `user.unassigned` need no migration, because the column stores the value as text. The target is the user; an assignment's entry also names the patient, so it shows in that patient's history and on the admin screen.
- The endpoints live under `/admin`, and `require_role(Role.admin)` sits on the router, not on each route, so a route added later cannot forget it. A test reads every `/admin` route from the OpenAPI schema and checks 403 for staff and 401 when signed out.
- The admin chooses a new user's initial password (12 to 1,024 characters) and tells the user. Only the Argon2id hash is stored.
- Deactivating keeps the user and their assignments, ends their sessions by deleting the rows, and is refused for the admin's own account.
- Only an active nurse or clinician can be assigned. Admin answers about patients carry only the id, MRN and name.
- A refusal raises `AdminRefused` with `conflict` set, as `fact_review.ReviewRefused` does: 409 when the current state is the reason, 422 when the request is wrong.

## Rejected
- **Admin routes under `/patients/{patient_id}/assignments`.** Every route with `{patient_id}` outside `/admin` declares `require_patient_access`, which answers 403 to an admin. Mixing an admin-only route into that path would make the rule have an exception and make `ST8CP2`'s sweep of patient routes harder.
- **A generated one-time password returned in the response.** It would appear in the browser's network log and need a "change your password" flow that the schedule has no checkpoint for. With synthetic users the admin typing one is enough.
- **Reactivating a user.** Not in `ST4CP6`, and a mistaken deactivation is fixed by adding the person again under another email. Add it with its own audit action if the demo needs it.
- **Deleting assignments when a user is deactivated.** It would erase "Since" and make the history say access was removed by nobody. Sign-in already turns away an inactive user.
- **`EmailStr` from Pydantic.** It needs the `email-validator` package. A pattern of one `@`, a dot in the domain and no spaces catches typing mistakes, and sign-in matches the stored text exactly anyway.

## Consequences
The admin screen (`ST4CP8`) needs only these endpoints and `GET /audit`. A new admin action is one function here and one `AuditAction` value. Without a reactivation endpoint, a deactivated email stays taken.
