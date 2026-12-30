# Accounts, access and audit

Who can sign in, what each role can reach, and what is recorded.

## Roles

Four roles, one per user (`users.role`). Staff reach a patient only through a row in `patient_assignments`, which an admin adds or removes, or which creating the patient adds. A patient user is a portal account the admin makes for one patient (`users.patient_id`); it reads that patient's record through `/portal` only, never through a staff route (decision `raggarwal24/015`).

| Role | Can see | Can do | Cannot |
|---|---|---|---|
| Nurse | Their assigned patients: documents, their status, facts, possible conflicts, the summary, the patient overview, the timeline and evidence search | Create a patient (and is assigned to it), upload documents, **Retry** a Failed document, answer a patient's concern, hide a document from the patient or show it again | Approve, correct or reject a fact; resolve, dismiss or reopen a conflict; generate a summary; make or approve a patient overview; reach any other patient |
| Clinician | Everything a nurse sees, for their assigned patients | Everything a nurse does, plus approve, correct or reject facts, resolve or dismiss a conflict with a note, reopen a decided one, generate, copy and print the summary, and make and approve a patient overview | Reach any other patient |
| Admin | Users (name, email, role, active or not, and a portal account's patient) and assignments, with each patient's name and MRN so staff can be assigned; the audit log's who, which action and which patient, without its details | Add users, portal accounts among them, deactivate them, assign and unassign staff to patients | Open any document, fact, conflict, summary or search result, for any patient |
| Patient | Their own record, through `/portal` only, and the patient overview a clinician approved while it is current | Send a concern about an item or a document, and change their password | Reach any staff or admin route (403), even for their own record; be assigned to a patient |

How the backend checks this on every request. All the checks live in `backend/app/auth.py`; no router reads the cookie, the role or the assignments itself, and nothing is cached, so a change takes effect on the next request.

1. **Who is asking.** Each route declares `CurrentUser`. It looks up the `careloop_session` cookie's SHA-256 hash in `user_sessions` and accepts it only if the session has not expired and its user is still active. Otherwise the answer is **401**. Only `/health`, `/auth/login` and `/auth/logout` work without a session.
2. **What their role allows.** Actions limited to a role declare `require_role(...)`: the review actions take `require_role(Role.clinician)`, the admin endpoints under `/admin` take `require_role(Role.admin)` on their router, so none can leave it out, and `GET /audit`, the one admin route outside `/admin`, declares it itself. Any other role gets **403**.
3. **Which patient.** Routes with `{patient_id}` in the path, outside `/admin`, declare `require_patient_access`, except `POST /patients/{patient_id}/summaries`, `POST /patients/{patient_id}/patient-overviews` and its `/approval`: they check for a clinician first and then call `check_patient_access`, so any nurse gets 403 there, assigned or not. Routes that reach the patient through another record, such as `/documents/{document_id}`, load the record and call `check_patient_access` with its `patient_id`. A nurse or clinician without an assignment to that patient gets **404**, the same as for an id that does not exist, so ids cannot be probed. An admin gets **403**, because admins never reach clinical content. A patient gets **403** too, for every patient id including their own ("This page is for clinic staff."): staff routes carry review notes and AI values, and the portal decides what a patient sees.
4. **What a query returns.** Lists and searches filter by patient inside the SQL query (`WHERE patient_id = ...`), so a result can only come from the patient whose access was checked. The patient list returns only the user's assigned patients.
5. **The frontend follows, the backend decides.** The route guards in the frontend hide screens a role cannot use, but every rule above holds for a request sent without the frontend.

Deactivating a user ends their sessions at once, and removing an assignment ends access to that patient on the next request. Review actions, and an admin's changes to users and access, record who did what and when in the audit log. The checks are tested in `backend/tests/test_access_api.py`, which lists every route from the app itself and fails until each has an access class. It sends every patient route as unassigned staff (404), with ids that do not exist (404, the same answer), as an admin (403), as the patient's own portal account (403) and, on a clinician-only route, as the assigned nurse (403), checking that none gets clinical text or changes anything; it also checks that staff get 403 on every `/admin` route, an admin 403 on the staff routes, the portal account 403 on every staff and admin route, staff and admins 403 on every `/portal` route, and everyone but the public routes 401 when signed out. Sessions and sign-in are tested in `test_auth.py` and `test_auth_api.py`, and ending access by deactivating or unassigning in `test_admin_api.py`.

## Screens

### Sign in, at `/sign-in`

For: nurse, clinician, admin, patient.

Signs in with email and password. A wrong password, an unknown email and a deactivated account all get the same message, which clears and focuses the password and keeps the email. The session lasts 12 hours and survives a reload; any page opened while signed out comes here, and returns to that page after sign-in. Staff then land on `/patients`, the admin on `/admin`. **Log out** in the account menu, on every screen, ends the session.

### Admin, at `/admin`

For: admin.

The shared rail opens three admin-only screens. Each shows loading, empty and failure states and lets the admin retry failed requests.

- **Users** (`/admin`) searches by name, email, role or linked patient. Selecting an account shows its identity, role, linked patient and status alongside the list. **Add user** opens an inline form for name, email, role and initial password. Patient accounts require a patient selected by name, MRN and birth date, with at most one account per patient. Creating selects the new user. Deactivating another active account requires confirmation and signs them out immediately.
- **Patient access** (`/admin/access`) shows patients in bounded pages with sticky names and MRNs and a column per nurse or clinician. Load assignments per visible patient. Unavailable rows never offer grants. Plus grants access to active staff. A check opens removal confirmation, including for inactive staff.
- **Audit log** (`/admin/audit`) shows recent events newest first in UTC, with actor, action, affected user and patient name and MRN when available. Search and action filters apply to loaded events, with older events available on demand. Narrow screens label fields within each row. No clinical details appear.

### Account, at `/account`

For: nurse, clinician, admin, patient.

Opens My account from the menu, sees their name, email and role beside the form and changes their password: the current one, then the new one twice, at least 12 characters, checked to match before it is sent. Each field has a visibility toggle. Explain the effect on other sessions before submission, focus the first invalid field, prevent repeat submissions while saving and clear the form on success. A wrong current password shows on its field; success says "Your password is changed." and signs them out in every other browser.

## Data

| Table | Fields | Relations |
|---|---|---|
| `users` | `id`, `email` (unique, stored trimmed and lowercase), `full_name`, `role` (nurse, clinician, admin, patient), `password_hash` (Argon2id), `is_active`, `created_at`, `patient_id` (a portal account's patient: unique, and set exactly when the role is patient, by the check `ck_users_patient_role`) | Has many `patient_assignments` and `user_sessions`; uploads `documents`. A patient user is a portal account, tied to one patient; a patient has at most one. Deactivated, never deleted, so what they made keeps its author. `python -m app.seed` adds one synthetic nurse, clinician and admin. |
| `patient_assignments` | `user_id`, `patient_id`, `created_at` | Links one nurse or clinician to one patient. The pair is the key, so the same access cannot be granted twice. It is the only way staff reach a patient. The database does not check the role: `assign` refuses an admin, and a nurse or clinician who creates a patient is assigned to it. |
| `user_sessions` | `id`, `token_hash` (SHA-256 of the cookie's token, unique), `user_id`, `created_at`, `expires_at` | Belongs to one user. One row per signed-in browser; log out deletes it, and deactivating a user deletes theirs. An expired session is refused, and its row stays. |
| `audit_log` | `id` (the order of entries), `created_at`, `actor_id`, `action` (`fact.approved`, `fact.corrected`, `fact.rejected`, `fact.reopened` (an undone fact decision), `conflict.resolved`, `conflict.dismissed`, `conflict.reopened`, `summary.generated`, `patient.created` (a nurse or clinician added the patient), `document.hidden_from_portal` (its details keep the reason) and `document.shown_in_portal`, `concern.raised` (with the fact and document ids) and `concern.answered`, `patient_overview.generated` and `patient_overview.approved` (with the `facts_hash` it was approved at), and an admin's `user.created`, `user.deactivated`, `user.assigned`, `user.unassigned`), `target_type` (the part of `action` before the dot), `target_id`, `patient_id`, `details` (JSONB: what changed, such as the values before and after a correction and the note) | Belongs to one user, the actor, and to one patient (null only for an action on no patient). Entries are added by `record_audit()` in `backend/app/audit.py` in the same transaction as the action. The ORM refuses to change or delete an entry; no code writes the table any other way. A conflict decision's `details` keep the rule, the fact ids, the reasons the clinician saw and the note; a reopening's also keep, under `undone`, the status, note, decider and time it undid. A `fact.reopened` entry keeps under `undone` the fact's status, review note, reviewer, time and correction it took back. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `POST` | `/auth/login` | Checks the email (in any case) and password, starts a 12-hour session, and sets its token in an HttpOnly, SameSite=Strict cookie, Secure unless `SESSION_COOKIE_SECURE=false` (local HTTP only). Answers with the user's id, email, name and role. Wrong details get 401 with the same message whatever the cause; an email over 254 characters or a password over 1,024 gets 422. | Anyone |
| `POST` | `/auth/logout` | Ends this browser's session and clears the cookie. Answers 204 even when signed out. | Anyone |
| `GET` | `/auth/me` | The signed-in user, with the same fields as log in, or 401. The frontend calls it on load to restore the session. | Any signed-in user |
| `POST` | `/auth/password` | Changes the user's own password from `{current_password, new_password}`. Answers 204, keeps this browser signed in and ends the user's other sessions. A wrong current password gets 422 "Your current password is not right."; a new one under 12 or over 1,024 characters, or the same as the current one, gets 422 with the reason. Nothing changes on a refusal. Not audited, like signing in. | Any signed-in user, a patient included |
| `GET` | `/admin/users` | Every user, by name: id, email, name, role, active or not, when they were added, and for a portal account its patient (`patient_id` and `patient_name`, null for staff). Never the password hash. | Admin |
| `POST` | `/admin/users` | Adds an active user from `email`, `full_name`, `role` and an initial `password` of 12 to 1,024 characters, which is stored only as its Argon2id hash, and for role `patient` the `patient_id` the portal account reads. Answers 201 with the user. An email in use, in any letter case and even by a deactivated user, gets 409, and so does a patient who already has a portal account ("This patient already has a portal account."); a malformed email, blank name, unknown role or short password gets 422, as do a patient role without `patient_id`, an unknown patient, and a `patient_id` for any other role. Records `user.created`, with the patient's id in its details for a portal account. | Admin |
| `POST` | `/admin/users/{user_id}/deactivate` | Deactivates the user and ends every session they have at once; the user and their assignments are kept. Answers with the user. Gets 409 if already deactivated, 422 for the admin's own account, and 404 for an unknown user. Records `user.deactivated`. | Admin |
| `GET` | `/admin/patients` | Every patient, by name, with only the id, MRN, name and birth date, so staff can be assigned and a portal account made for the right patient (the birth date tells two of the same name apart). No clinical content. | Admin |
| `GET` | `/admin/patients/{patient_id}/assignments` | The staff assigned to the patient, by name: user id, name, role, active or not, and since when. An unknown patient gets 404. | Admin |
| `POST` | `/admin/patients/{patient_id}/assignments` | Gives the nurse or clinician `user_id` access to the patient. Answers 201 with the assignment. Access already given gets 409; an admin, a portal account, a deactivated user or an unknown user gets 422; an unknown patient gets 404. Records `user.assigned` on the patient. | Admin |
| `DELETE` | `/admin/patients/{patient_id}/assignments/{user_id}` | Removes that access, effective on the user's next request. Answers 204; gets 409 when there was no access, and 404 for an unknown patient or user. Records `user.unassigned` on the patient. | Admin |
| `GET` | `/patients/{patient_id}/audit` | The patient's audit log, newest first: every action on the patient (fact reviews, conflict decisions, summary requests, its creation, and staff given or losing access) with its time, the actor's id and name, the action (such as `fact.corrected`), its target, and its details (such as the values before and after a correction, and the note). At most `limit` entries (1 to 200, default 50), older than `before_id` when given, for the next page. | Nurse or clinician assigned to the patient |
| `GET` | `/audit` | The newest audit entries for the admin screen, paged like the patient's log: every patient's, and those on no patient (`user.created`, `user.deactivated`). Each says when, who, which action, and which patient (name and MRN, or none). An admin's own change to a user (`user.*`) also names that user (`user_name`). It leaves out every other target and the details, which are clinical content. | Admin |

## Done when

| Feature | Done when |
|---|---|
| Sign-in | A seeded nurse, clinician or admin enters their email, in any letter case, and password on the sign-in screen and lands on the first screen for their role: the worklist for a nurse or clinician, the admin screen for an admin. The session cookie is HttpOnly, so the page's scripts cannot read it. |
| Sign-in: wrong details | A wrong password, an unknown email and a deactivated account all get the same 401 and the same message on screen, "That email and password don't match. Try again.", and no session, so the answer does not reveal which emails exist. |
| Sign-in: session | Reloading the page keeps the user signed in for up to 12 hours (`SESSION_HOURS`). After **Log out**, or as soon as an admin deactivates the user, the old cookie gets 401 on every request and the app returns to sign-in. |
| Sign-in: signed out | Every endpoint except `/health`, `/auth/login` and `/auth/logout` answers 401 without a session, and every screen except sign-in and the not-found page sends the user there. A screen for another role sends the user to their own first screen. |
| Patient access | A nurse or clinician sees only the patients assigned to them, and can open, upload to and search only those patients. |
| Patient access: other patients | A request for an unassigned patient, or for one of its documents, by id gets 404, the same answer as an id that does not exist, and contains none of that patient's data. |
| Patient access: admin | An admin gets 403 on every patient, document, fact, conflict and summary endpoint. The admin screen shows users and assignments and no clinical content. |
| Audit log | Every approve, correct, reject, conflict resolved or dismissed, summary request, patient created and admin change adds one entry, saved in the same transaction, with the time, the actor, the action and the patient. A refused or repeated action adds none, and the app refuses to change or delete an entry. |
| Audit log: who sees what | A patient's nurses and clinicians read its full log, with the values before and after each correction and the note. The admin sees every patient's entries with the patient's name and MRN, and the entries on no patient, such as adding a user, but no targets or details. |
| Password change | Every user changes their own password on the Account page with the current one and the new one twice (12 characters or more); their other browsers are signed out. A wrong current password gets "Your current password is not right." on its field. |
