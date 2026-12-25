# 028: Say which documents are not read yet wherever a count or the allergy band could look complete

- **Date:** 2026-12-04
- **Status:** Accepted
- **Checkpoint:** None (found running the stack locally while the model could not be reached)

## Context
With Gemini unreachable, all 24 seeded documents ended Failed. The patient list's sentence under the heading still said "Nothing is waiting for review.", because `openWork` counted only facts to review and open conflicts, and every patient's allergy band said "Allergies not recorded. No document read so far lists any." Both are true of what was read and misleading about what was not: a failed or unread discharge summary can hold the patient's penicillin allergy. The list also loaded once, so while documents were being read its Failed column stayed at 0 until a reload; the Documents tab and the workspace heading already poll while a document is Queued or Reading (`ymarwaha/023`).

## Decision
- The list's sentence adds "N documents could not be read." and "N documents are still being read." after the open work, from `failed_document_count` and `reading_document_count`, which `GET /patients` already sends. "Nothing is waiting for review." appears only when all four counts are zero.
- The list loads again every `POLL_MS` (2 seconds) while any patient has a document being read, and stops when none has, the rule the Documents tab and the heading follow. A failed poll keeps the list on screen.
- `AllergyBand` takes `unreadDocuments` (Failed, and Queued or Reading) from `PatientHeader`. With any, "Allergies not recorded." reads "No document read so far lists any, but 3 documents could not be read and 1 is still being read, so this may be incomplete.", and a known list adds "1 document could not be read, so this may be incomplete." The four states of `ymarwaha/027` are unchanged: this qualifies "not recorded" and the known list and adds no state.

## Rejected
- **A fifth allergy state, such as "Allergies unknown".** The NHS states `ymarwaha/027` follows have none for this. "Not recorded" stays right for what was read, and the added clause says why it may change.
- **Turning the band amber or red while documents are unread.** Red is for an allergy itself, and amber already marks the Failed count and notice on the same screen. The words carry it without a second warning colour.
- **Polling the list all the time.** Requests while nothing can change, which `ymarwaha/023` also rejected.

## Consequences
No screen says nothing is waiting, or that no allergy is recorded, without saying which documents it has not read. The list's polling stops once every document is Done or Failed, so an idle list sends no requests.
