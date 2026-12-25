# 017: Cancel a branch's replaced pipeline, and run the pipeline in 7 jobs instead of 9

- **Date:** 2026-11-30
- **Status:** Accepted. Merges the `data-tests` job of `dgupta57/004` into `python-tests`.
- **Checkpoint:** none (pipeline speed)

## Context
Pipelines were slow again with no change to `.gitlab-ci.yml`. GitLab's jobs API for the 26 green pipelines on 2026-11-29 and 30 showed that the jobs run as fast as before, but each waits a median of 100 to 170 s for a runner, and up to 15 minutes (`docs/performance/ci-pipeline.md`). The runners are shared by the course. We ran 40 pipelines in 12 hours on 14 branches. Each asked for 9 runner slots, and each ran to the end even after a newer push to its branch replaced it.

## Decision
- `workflow: auto_cancel: on_new_commit: interruptible`, with every check job `interruptible: true`. A push cancels the older pipeline on the same branch. A deploy job is not interruptible, so a deploy is never stopped halfway.
- `frontend-lint` runs ESLint, then the type check: one `npm ci` and one slot instead of two. Both run even if the first fails, so one push shows both results.
- `python-tests` installs `data/requirements.txt` (which includes the backend's) once, then runs the backend's tests and the data's ruff and tests. Both suites run even if the first fails.
- The `lint` stage still has a linter and a type check for each language, and the `test` stage the unit tests, as the course asks. SAST, secret detection and the smoke test are unchanged.

## Rejected
- **Merge `python-lint` into the tests.** It saves one more install, but the course asks for jobs in both the `lint` and the `test` stage.
- **Run jobs only when their folder changes (`rules: changes`).** On a branch pipeline `changes` compares with the previous push only, so the last pipeline on a branch could skip tests a merge needs; the starter pipeline also says not to skip checks.
- **Make every job interruptible through `default:`.** A deploy job added later would inherit it and could be cancelled halfway.
- **A runner of our own.** Course staff run the runners.

## Consequences
- The waiting time depends on the whole course's load, which we cannot change; we now ask for fewer slots and give them back sooner.
- A failing type check and a failing lint now show in one job; its log says which. The same for backend and data tests.
- A job that must never be cut off (a deploy) must leave `interruptible` unset.
