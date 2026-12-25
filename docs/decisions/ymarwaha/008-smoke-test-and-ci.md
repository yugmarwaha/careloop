# 008: One smoke-test script, run where it matters; CI caches packages

- **Date:** 2026-11-24
- **Status:** Accepted; its package caches are superseded by `ymarwaha/012`
- **Checkpoint:** YT5CP1, YT4CP2

## Context
CI must stay fast without skipping checks. The unit tests take under a second; the time goes into installing packages, and the smoke test builds Docker images (about 2 to 3 minutes).

## Decision
- `smoke-test.sh` is the same script on a laptop and in CI. It runs under its own Compose project name and port, so it never touches a developer's own stack.
- The `smoke-test` CI job runs on `main` and on branches with an open MR, with images pulled through `mirror.gcr.io`.
- pip and npm downloads are cached between pipelines, keyed on the lock files.
- Unit tests use SQLite in memory and the fake model, so they need no services.

## Rejected
- **Run the smoke test on every push.** Minutes per push for little extra safety.
- **A CI-only smoke script.** Nobody could run the same check before pushing.
- **Skipping jobs when unrelated files change.** It would weaken checks; the course forbids that.
- **A PostgreSQL service for the unit tests.** Slower, and SQLite already covers the logic; the real database is checked by the smoke test.

## Consequences
The smoke test only runs once an MR is open, so push once more after opening it. When extraction lands (YT4CP6), the smoke test must upload through the API with the fake model and require Done.
