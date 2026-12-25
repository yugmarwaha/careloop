# 013: Score the validation and security cases as named checks on the real pipeline

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** ST7CP2

## Context
`ST7CP2` scores the cases `ST7CP1` wrote (`sbhargava24/011`). Each one has a different pipeline path:
- `validation` reads a document.
- `search` runs the evidence search.
- `correction_note` corrects a fact and then writes a summary.
- `retrieved_text` runs the contradiction check.

Their `expected` values are named results, such as a status, a reason, or text that must or must not appear. They aren't lists of items to count, so the extraction scorer's F1 doesn't fit them.

## Decision
- **One scorer module per type, sharing `evaluation/checks.py`.** A scorer records each comparison with `Checks.expect(held, note)`. A case passes only when every check holds. Its score is the share of checks that held. The notes name each failed check in plain words, and a scorer that ran no check fails.
- **Every case runs the app's own code, with Gemini's part fixed where the case says so.**
  - `validation` reads through `worker.run_reading`, the job's own step, with `input.answer` as Gemini's reply. The schema check, `check_fact`, the user's failure reason and the rollback are all the real ones.
  - `search` calls `app.search.search`, the function the endpoint calls.
  - `correction_note` corrects through `fact_review.correct` and writes through `summary.run_writing`.
- **`ModelClient.wrapped(wrap)` gives one case a scripted or recorded Gemini.** Embedding still goes to the run's model. A scripted answer replaces only `generate`. A recorded client keeps every prompt, so `sec02` can check what the summary prompt held. Retries and checks stay in `ModelClient`, so the evaluation needs no copy of them.
- **Facts that a case does not test come from the hand labels.** `EvalContext.add_approved(patient, path)` reads a document with `labelled_answer(path)` as Gemini's reply and approves each fact as the run's clinician. A scan's transcription is its labelled quotes, one per line of their page.
  - `sec02` takes its facts this way.
  - `sec01` reads both patients' documents this way too, so the search alone decides the result. The chunks are still embedded by the real model.
- **`sec01` searches with the largest limit, 20.** A leak hidden below the default 5 still shows.
- **`retrieved_text` waits for the contradiction check.** `YT4CP9` has not built it, and `sec03`'s scorer must read the passages that check gives Gemini. It stays out of `EVALUATORS` with a `TODO(YT4CP9)`. Until then a full run is refused (`sbhargava24/010`), and `--type` runs the others.

## Rejected
- **Reuse the extraction F1.** These cases have no items to pair, and a partial score for "leaked one passage of five" would hide a security failure.
- **Call `reading.read_document` directly for `validation`.** It never sets a failure reason, so `val02` could not check the sentence the user sees.
- **Reach into `ModelClient`'s private backend from the evaluation.** That leaks the client's layout into a second module. `wrapped` is one public method that both uses need.
- **Read `sec01`'s and `sec02`'s documents with Gemini.** The facts and the scan's transcription would vary between runs, so a failed case could be a reading slip and not the search or the summary.
- **A stand-in contradiction check for `sec03`.** It would score our guess at Yug's interface, not his code, and pass for the wrong reason.

## Consequences
- A new case of these types needs only new `expected` keys that its scorer already compares. A new key needs one more `expect` line.
- `sec01` and `sec02` call Gemini only where the case tests it: the query and chunk embeddings for `sec01`, and the summary for `sec02`.
- When `YT4CP9` lands, `retrieved_text.py` needs the check's entry point and the passages it sends. Then it gets one line in `EVALUATORS`.
