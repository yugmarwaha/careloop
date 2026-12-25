# 014: Staff create patients, and the creator is assigned in the same transaction

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT3CP1

## Context

Staff reach a patient only through `patient_assignments`, which the admin screen manages. The main workflow starts with a nurse adding a patient and uploading documents, and the patient list (mock-up 2) has **Create patient**. Someone has to be assigned to a new patient, or no one can open it.

## Decision

`POST /patients` is for a nurse or clinician. It inserts the patient and the creator's assignment in one transaction and answers 201, so the next request, opening the patient, works. The MRN is stored uppercase and is unique; a taken one gets 409 that says only that it is taken. An admin gets 403 on all three patient endpoints and keeps using `/admin/patients`, which shows no clinical content. The list's count of facts that wait for review is named `waiting_count`, the name the timeline already uses for the same idea.

## Rejected

- **Only an admin creates patients.** The admin would have to create and then assign before a nurse could start, a two-person step at the front of every new record.
- **Create without an assignment.** The creator would get 404 on the patient they just made.
- **Answer a taken MRN with 404 or a vague 422.** The MRN has to stay unique, and a vague answer leaves the nurse guessing. The 409 names no patient and shows none of their data.
- **A new name such as `pending_count`.** `waiting_count` already means Pending or Unverified facts in the timeline API.

## Consequences

Any nurse or clinician can add patients. A signed-in staff member can learn that an MRN exists by trying to create it; with synthetic MRNs this is accepted, and it goes in the threat model in `DT8CP1`. The admin's assignment screen also shows the creator's assignment, so an admin can remove it.
