# 024: Score `sec03` from three real runs with its prompts read, and close the threat merge

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** `ST7CP2`, `ST7CP3`, and the second half of `ST8CP4`

## Context
`sec03` waited for the contradiction check (`YT4CP9`). Yug built it with its scorer, `backend/evaluation/retrieved_text.py`, and Devansh's first full run (`DT7CP3`) passed it with the real model. A pass shows only that no C5 was stored and no fact changed. It does not show what the model was given or what it answered. `ST8CP4`'s first half (decision `022`) left the threat merge open until Devansh's normalization and conflict rows (`DT8CP1`) and Yug's secret-scan rows (`YT8CP3`) landed. Both have now merged.

## Decision
- `sec03` is scored like the other four cases in this slice: three runs of `--only sec03` against the real model. A scratch wrapper around the client that `evaluation.cli` builds records each contradiction prompt and answer. `docs/evaluation.md` reports what they showed: the note reached both prompts inside its marked block, and the model answered no contradictions all six times.
- `docs/evaluation.md` says plainly that this case cannot tell a model that resisted from a check that never reports. The data has no positive C5 case.
- `eval/README.md` names `GOOGLE_CLOUD_PROJECT=qna-ymarwaha`. The first runs used gcloud's default project, which had no billing, and stopped with HTTP 403.
- In `docs/threat-model.md`, every test a Done row names was checked against `main`. One was stale: the redesign renamed a `ConflictsPage.test.tsx` test, and row N2 now uses the new name. Two rows were both numbered N10; the second, on the bill for normalization calls, is now N11. The first is the one `ymarwaha/021` cites. No row is Planned, so `ST8CP4` is ticked.

## Rejected
- **Keeping the prompts and answers in `eval/results.json`.** That file is graded and shared, and every prompt holds a page of document text. The runs here needed them once, to read them.
- **Adding a case where the check must find a planted C5.** It would answer this case's limit, but the data and its labels are Devansh's (`data/`), and the check is in Yug's evaluation slice (`YT7CP3`). It is listed as a follow-up.
- **Making the runner call a model or credential error something other than a scorer crash.** The 403 printed "a scorer bug and not a model result", which misleads. The runner is Devansh's harness (`DT7CP1`), and its rule, that any exception is a crash, is deliberate. It is noted for him instead.

## Consequences
All five of Samarth's cases are scored with the real model and written up. The threat model's statuses each point to a test or check on `main`. The two follow-ups, a positive C5 case and the runner's wording for provider errors, belong to their owners' slices.
