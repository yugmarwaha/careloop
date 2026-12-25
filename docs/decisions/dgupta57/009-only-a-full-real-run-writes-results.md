# 009: Only a full run against the real model writes `eval/results.json`

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT7CP1

## Context

`eval/results.json` is the file that is committed and graded (rubric R17, R20): it must cover every case and come from the real model. While writing scorers, teammates will run one case or one type many times, and may try the harness with the fake model. If those runs wrote the same file, a partial or fake result could be committed by accident and look like the real one.

## Decision

`eval/run_eval.py` writes `eval/results.json` only when it runs every case with the real model. A run with `--only`, `--type` or `--mock` prints each result and writes a file only where `--out` says. It refuses `--out eval/results.json`. `MODEL_PROVIDER=mock` without `--mock` refuses to start, so a missing setting cannot pass the fake model off as Gemini. Every refusal happens before the database is rebuilt and before any model call.

## Rejected

- **Always write `eval/results.json`.** One debugging run of a single case would replace the full results, and `git add -A` would commit it.
- **Merge a partial run into the existing file.** The file would mix runs from different code and prompts under one `run_at`, so it would no longer say what one run found.
- **Mark partial or fake runs inside the file and leave it to review.** Nothing reads that mark before a commit, and a reviewer would have to notice it.

## Consequences

The committed file always means "every case, the real model, one run". Iterating on a scorer needs no care about overwriting it. Keeping a partial run's results takes `--out`.
