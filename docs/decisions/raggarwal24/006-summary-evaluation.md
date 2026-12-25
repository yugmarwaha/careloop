# 006: Summary cases read facts from the hand labels and pass only when every check does

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** RT7CP1, RT7CP2

## Context
The summary is the last model call in the workflow, and it depends on two earlier steps: the reading that finds the facts and the clinician's review. A summary case must say whether the summary keeps to the reviewed facts, without a reading mistake or a reviewer making it fail for the wrong reason. The schedule asks for five cases: a rejected fact is excluded, every sentence is cited, a corrected value is used, the summary is out of date after an upload, and a made-up quote is marked Unverified.

## Decision
- Each case reads its PDFs through `reading.read_document` with a model that answers from the document's hand labels, so every check after it, the evidence check included, runs as in the app. `made_up_quotes` swaps one quote to play a model inventing evidence.
- The review goes through `fact_review`'s own `approve`, `correct` and `reject`, and the real model writes the summary through `summary.run_writing`, the worker's step.
- Every case checks that the summary is Ready and that each kept sentence cites only facts that were approved or corrected when it was written. `expected` adds the case's own checks, by name. The score is the share of checks passed; a case passes only when all pass.
- Words are matched in any case on the kept sentences only: what the citation check dropped never reaches a clinician.
- Only PDFs: a scan's page text is Gemini's own transcription, which the hand labels do not hold.

## Rejected
- **Reading with the real model.** An extraction slip would fail a summary case, which would then measure the reading twice; the extraction cases already measure it.
- **Asking a second model to grade the summary.** Its judgement would need its own evaluation; the checks here are exact and repeatable.
- **Passing a case on a score threshold.** A summary that names a rejected drug once is a failure however many other checks pass.
- **Matching words in the dropped sentences too.** A made-up sentence the citation check removed is the check working, not a failure of the case.

## Consequences
`sum02` (`min_kept_share` 1.0) fails whenever the citation check drops a sentence, which is how the evaluation finds correct sentences the number check drops, such as a count (`003`). The `--mock` run fails every summary case, because the fake model answers `{}`; the unit tests use a model that writes one faithful sentence per fact instead.
