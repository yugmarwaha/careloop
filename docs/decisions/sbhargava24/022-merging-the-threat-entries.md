# 022: Merge the threat entries by checking each against `main`, and test M4 from the code

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** `ST8CP4`, its first half: merge the threat entries. Devansh's section (`DT8CP1`) and Yug's secret-scan rows (`YT8CP3`) are still to come, so the checkpoint is not ticked yet.

## Context
Each teammate wrote their threats while their feature was still being built, so many rows said **Planned** for a checkpoint that has since merged: the review API (`RT4CP4`), the evidence check (`RT4CP5`), the review screen (`RT4CP6`), the summary (`RT4CP7`) and the deploy job (`ST6CP1`, `ST6CP2`). The status line also allowed "Done" for code in an open merge request. TB5, the deploy boundary, had no threats of its own. And M4, "an injection makes the model approve its own facts", was reduced by the schema having no `status` field, which nothing tested.

## Decision
- Each stale row is rewritten only after finding, on `main`, the code that reduces it and the test that checks it. The row names that test. Where no automatic check exists, the row says so (D1).
- **Done** now means on `main` only, now that every listed reduction has merged.
- TB5 gets its own section, D1 to D5, from decision `sbhargava24/007`, `.gitlab-ci.yml`, `deploy-on-vm.sh` and `docs/deployment.md`.
- M4 gets a test in `tests/test_injection_paths.py`: for every `.generate(` call the code makes, it imports the answer schema the call names and fails if that schema, or any model nested in it through lists and unions, has a field in `DECIDED_ELSEWHERE` (`status`, `correction`, `corrected_by`, `corrected_at`, `problems`, `kept`, `drop_reason`). It was seen to fail with a `kept` field added to the summary's `DraftSentence`.

## Rejected
- **A test of `ExtractedFact` alone.** Simpler, but the summary, normalization and the planned contradiction check each have their own schema, and a new one would go unchecked. Reading the schemas from the calls means every new path is checked without being listed.
- **Deriving the forbidden names from `Fact`'s fields not in `ExtractedFact`.** That set also holds fields the model may legitimately answer, such as `drug_class` in normalization's `NameAnswer`. A short named list says what is protected.
- **Leaving the stale rows to each owner.** `ST8CP4` is the merge, and the rows were wrong in a graded document. Each owner's text is kept; only the status and the "will" wording changed.
- **Checking D1 live.** It needs a Google Cloud sign-in that a test or CI job does not have, and trying the token exchange from another branch would need a pipeline built to fail. The row says it is not tested automatically.

## Consequences
Every status in the threat model points to something a reader can run or open. A new model call with a schema that carries `status` or a check's verdict fails CI. When `DT8CP1`, `YT8CP3` and `YT4CP9` land, their rows need the same check against `main`, and then `ST8CP4` can be ticked.
