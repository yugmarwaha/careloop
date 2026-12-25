# 016: CI retries the clone and runner failures, never a failed check

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** YT7CP2

## Context
Pipeline 1848076 failed on `typescript-typecheck` with no change to the frontend. The job never ran `tsc`: the runner could not reach `git.doit.wisc.edu` to clone the repository and gave up after about 2 minutes (exit code 128). The other seven jobs on the same commit passed, and the type check passes locally. A failure like this blocks a merge request until someone notices and presses Retry.

## Decision
- `GET_SOURCES_ATTEMPTS: 3` and `ARTIFACT_DOWNLOAD_ATTEMPTS: 3` in `.gitlab-ci.yml`: the runner tries the clone, and any artifact download, up to three times inside the same job.
- A `default: retry` of up to 2 runs, only for failures outside our code: `runner_system_failure`, `stuck_or_timeout_failure`, `scheduler_failure`, `api_failure` and `data_integrity_failure`.

## Rejected
- **Retry on every failure (`retry: 2`).** A failing test or lint would run three times before it showed, and a flaky test would be hidden. The starter pipeline also says not to weaken any check.
- **`allow_failure` on the job.** That weakens the check itself.
- **Leave it to pressing Retry.** It works, but each glitch costs a reviewer a round trip.

## Consequences
- A lint, type check or test that fails (`script_failure`) still fails the pipeline on the first run.
- A clone glitch now costs one more attempt of the clone, not a failed pipeline. If the network stays down for all three attempts, the job still fails and needs a Retry.
