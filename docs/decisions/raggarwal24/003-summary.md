# 003: The worker writes the summary, and every sentence must trace to a fact

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** RT4CP7

## Context
The summary is the last step of the main workflow: Gemini writes it from the facts a clinician approved or corrected, and every sentence must link to its source. The proposal drew the summary as a model call from the API. A model call can take up to 60 seconds and is retried three times, while nginx gives a request 90 seconds. The summary must also show when a new document or a later review has made it stale, and a model failure must leave the last summary in place.

## Decision
- Writing runs in the RQ worker, on the queue the documents use. `POST /patients/{id}/summaries` stores a Generating attempt, records an audit entry and answers 202; the screen reads `GET /patients/{id}/summary` until the attempt is Ready or Failed. One attempt runs at a time per patient.
- Gemini gets the approved and corrected facts, with the corrected values, as one `untrusted` block of JSON lines (`validation.build_prompt`). The clinicians' notes are never sent. It answers with sentences, each listing the ids of the facts it states.
- The citation check, `validation.check_sentence`, drops a sentence that cites no fact, cites a fact outside the approved set, or states a number that none of its cited facts gives. Every sentence is stored with `kept` and `drop_reason`; only kept ones are shown. A summary with no kept sentence fails.
- A summary stores what it was built from: the patient's newest document id and a SHA-256 of its facts' ids and current values. A reader compares them with the record now and gets the reasons it is out of date.
- `GET` returns the latest Ready summary as `current` and any newer Generating or Failed attempt as `attempt`, so a failure shows its reason beside the last good summary instead of replacing it.

## Rejected
- **Writing in the request, as the proposal drew it.** A slow model would become a 504 from nginx, with the work still running behind it, and the screen could not show progress.
- **Checking citations only for presence.** Gemini could cite fact 1 and still write a dose fact 1 does not give. The number check catches the made-up dose, value or year that would do harm; it cannot catch a wrong word, which the clinician reads with the sources.
- **Dropping a whole summary for one bad sentence.** One stray sentence would cost the clinician every good one; dropping only that sentence, and saying how many were dropped, keeps the useful part.
- **A stored `out_of_date` flag set by the upload and review code.** Every module that changes the record would have to remember to set it. Working it out on read from the newest document and the facts' fingerprint needs no other module to change.
- **Sending the notes.** They are free text a person wrote, a way to inject instructions, and the summary does not need them.
- **A join table for sentence citations.** The list is read and written whole, and approved facts are never deleted.

## Consequences
The summary screen (RT4CP8) polls `GET` while `attempt.status` is `generating`. The worker must run for summaries, as for documents. With `MODEL_PROVIDER=mock`, the fake model answers `{}`, so a summary fails as uncheckable; tests script real answers. The number check can drop a correct sentence that adds a count, such as "three medications"; the evaluation (RT7CP2) reads the dropped sentences to see how often.
