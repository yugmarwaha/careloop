# 032: Test who may call a route once, in `test_access_api.py`, and each rule once

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** none (test upkeep)

## Context
The backend suite had grown to 1,074 tests. Many of them checked something another test already checked:
- **Access, per feature.** Each API file had its own matrix of who is refused: `test_fact_api.py` sent four actions as five users (20 tests), and `test_conflict_api.py` sent three actions as five users (15 tests). `test_admin_api.py` sent every admin route as two staff roles (14 tests). `test_documents_api.py`, `test_summary_api.py`, `test_timeline.py`, `test_audit_api.py`, `test_patients_api.py` and a small probe app in `test_auth.py` each had their own. `test_access_api.py` (`sbhargava24/015`) already checks every patient route from the app's own route list, for unassigned staff and admins.
- **The same rule in the module test and the API test.** For example, a conflict decided without a note was checked six ways in `test_conflict_review.py` and four more in `test_conflict_api.py`, though the three actions share one body model (`ReviewIn`) and one error mapping (`_apply`).
- **Parametrize rows that restate a table.** `parse_frequency` and `parse_route` are dictionary lookups after case and space folding. 39 rows mostly checked dictionary entries one by one, beside a test that checks every spelling in the labels and recordings.

A failing check then failed in several files at once, and a new route needed its access written into its own file and into `test_access_api.py`.

## Decision
- **Access is tested in `test_access_api.py` only.** It gained the cases the feature files had covered and it had not. The assigned nurse gets 403 on each route in `CLINICIAN_ONLY`. Ids that do not exist get 404 with the same answer as a refusal, and an admin gets 403 for them too. Staff get 403 on every admin route, and an admin gets 403 on the staff routes. A feature's own tests check what its routes do for the users allowed to call them. I saw the nurse check fail when a route nurses may call was marked clinician-only.
- **An API test checks each status code once; the module's tests check the rule behind it.** The API keeps one 409 and one 422 per resource, with its message. The service tests keep the variants, such as each decision with a blank note, and resolved then dismissed.
- **A parametrize table keeps one row per way the code reads its input,** not one per entry in the code's own table: case and spaces, punctuation, course lengths, unknown spellings, empty and missing.
- **A test goes when another test already asserts all of it.** Examples: `test_users.py`, which `test_tables.py` and the admin and sign-in tests cover; the service-level assign and unassign tests, which the admin endpoint tests check end to end; and `test_a_rejection_removes_the_facts_conflicts`, which is the first half of `test_reopening_a_rejection_brings_back_the_facts_conflicts`.

The suite went from 1,074 tests to 923. Statement and branch coverage of `app/` and `evaluation/` stayed at 99%. The only lines no longer covered are the two of `database.get_db`, which every request in the smoke test runs.

## Rejected
- **Merging parametrized sweeps into one loop to lower the count.** The sweeps over every recording and every labelled quote name the file that fails. A loop would hide that and test nothing less.
- **Trimming `test_validation.py`, `test_conflicts.py`, `test_guard_secrets.py` and the evaluation tests.** Each of their rows is a distinct case of a safety check, a conflict rule, a credential pattern or a rule for the graded results file. They are what the suite is for.
- **Dropping every test that covers no line another test misses.** At the start, 896 of the 998 test contexts covered nothing unique. Line coverage cannot see what a test asserts: the evidence check's negative cases, for one, run the same lines as its positive ones.
- **Keeping the per-feature access tests beside `test_access_api.py`.** They were the duplication. They also tested less than the general check: each named a few routes by hand, which is the failure `sbhargava24/015` rejected.

## Consequences
- A new patient route gets its access tested by adding one line to `PATIENT_ROUTES`, and one to `CLINICIAN_ONLY` if nurses may not call it. Its feature tests need no refusal cases.
- `docs/specs/access.md` and `docs/threat-model.md` (A1, A2, A3, A6, N10) now cite `test_access_api.py` for access.
- Kept on purpose, though they look like duplicates: `test_search.py`'s endpoint check that another patient's text never reaches the answer, the only check that the route passes its own patient to the search; and `test_timeline.py`'s empty timeline, the only test of the early return that keeps an empty `IN ()` query from running.
