# 019: The backend gives each patient's age, creating a patient is audited, and one module owns "waiting"

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** DT4CP3

## Context

The patient list (mock-up 2) and the workspace heading both show a patient's age and how many facts wait for review, and the timeline already counts waiting facts per document. Three questions came up while building the patient API: where the age is worked out, whether adding a patient goes in the audit log, and where the meaning of "waiting" lives once two modules count it.

## Decision

- **Age.** `patients.age_on(date_of_birth, today)` works out whole years, and `PatientOut` carries `age` beside `date_of_birth`. Every screen shows the backend's number. Someone born on 29 February turns a year older on 1 March in other years.
- **`patient.created`.** `create_patient` records `AuditAction.patient_created` on the new patient, in the same commit as the patient and the creator's assignment. The target is the patient, so the entry shows in both the patient's history and the admin's recent events.
- **`WAITING_STATUSES`.** It moves from `timeline.py` to `fact_review.py`, beside `ACCEPTED_STATUSES`, and both the timeline and the patient list import it. Fact review is where facts change status, so it owns which statuses are still waiting.

## Rejected

- **The frontend works out the age.** Each screen would need its own copy of the birthday rule, and the list and the heading could disagree around midnight or in another time zone. The frontend still gets `date_of_birth` for anything else it needs.
- **Store the age in a column.** It is stale the day after a birthday, and nothing would update it.
- **No audit entry for a new patient.** The creator's access would show on the admin's assignment list with no entry saying where it came from.
- **Record `user.assigned` for the creator's access.** That action is an admin's change to someone's access, with the user as target. Reusing it would show the nurse as having assigned themself, and hide that a patient was created.
- **Keep `WAITING_STATUSES` in `timeline.py` and import it from there.** The patient list would depend on the timeline for a rule about review.
- **Copy it into `patients.py`.** Two copies could drift apart, so the list and the timeline would count different facts.

## Consequences

A new screen that shows age or a waiting count takes it from the API rather than adding its own rule. A new fact status has to be placed in `ACCEPTED_STATUSES`, `WAITING_STATUSES`, or neither, in one file. The admin screen needs a phrase for each audit action, so `patient.created` is added to `ACTION_WORDS` in `frontend/src/pages/AdminPage.tsx`.
