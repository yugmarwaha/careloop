# 015: One test that checks access on every route the app has

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** ST8CP2

## Context
Decision `004` puts every access rule in `app/auth.py`, but each route still has to call it. A patient route declares `require_patient_access`, or loads its record and calls `check_patient_access` (`/documents/{document_id}`, `/facts/{fact_id}`), or takes a role and checks inside (`POST /patients/{patient_id}/summaries`). Each feature's own tests check its own routes. Nothing checked that the next route would get a guard. `ST8CP2` asks for a test of every patient route, search included, and that an admin cannot read clinical content.

## Decision
- **`backend/tests/test_access_api.py` lists the routes from the app's OpenAPI schema, not from a hand-kept list.** Every route must be in one class: public, signed in, staff, admin (`/admin/...` and `/audit`), or a patient route. An unclassed route fails the test with its name. A route whose path has `{patient_id}`, `{document_id}` or `{fact_id}` outside `/admin` must be a patient route.
- **Each patient route has one request the assigned clinician may send,** such as an upload or an approval with a note. That request is sent by a clinician and a nurse assigned to another patient, and by an admin. The clinician must get 404, the same as an id that does not exist. The nurse gets 404, or 403 on a clinician-only route. The admin gets 403 (`docs/specs/access.md`, **Patient access: admin**). None of the answers may hold clinical text, and every table and stored file must be unchanged afterwards.
- **The assigned clinician then sends the same request and must succeed.** So a refusal comes from the guard, not from a missing row.
- **Every clinical text in the test data holds `CANARY`.** That covers fact names and quotes, page text, the file name, the failure reason and the review note. No admin `GET` route and no refused answer may contain it. Patient names and MRNs are not clinical content: the admin assigns staff by them (`008`).
- **The admin is also assigned to the patient,** as a nurse later made admin would be. Only the role check refuses them.
- **Every route but `/health`, `/auth/login` and `/auth/logout` must answer 401 without a session.** Logging out answers 204 even when signed out, so the button always works.

## Rejected
- **A hand-kept list of routes to test.** A forgotten route would be the untested one, which is the failure this test exists to catch.
- **Checking only that each route declares `require_patient_access`.** Several safe routes check inside the handler instead, and a declared dependency proves nothing about the answer.
- **Refusals without the allowed request.** A 404 from a request that names a missing row would pass while the guard was gone.
- **One expected answer for every refused user.** A nurse on a clinician-only route meets the role check first. Its 403 reveals nothing, because it is the same for every id.

## Consequences
- A new route fails this test until its author picks a class. A new patient route also needs a request in `PATIENT_ROUTES`. The search route (`ST4CP9`, !45) adds its line in whichever of the two merge requests merges second, because the test fails without it.
- Breaking a guard fails the test. I checked this by dropping the assignment check from the summary route or the fact routes, by letting admins past `check_patient_access`, by leaking audit details to `/audit`, and by adding an unguarded route. Each change failed the test.
