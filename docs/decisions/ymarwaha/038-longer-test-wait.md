# 038: Frontend tests wait up to 10 seconds

## Context

`sbhargava24/018` set every `findBy` and `waitFor` to wait up to 5 seconds, with 15 seconds per test, because CI's shared runner can be 20 times slower than a laptop. After the redesign (decisions `031` to `037`) every screen renders inside a heavier shell: the rail with its patient list, the account menu, and a tip on most icons. On the merge request's pipeline, the Documents tab's first lookup (`findByRole('link', { name: 'labs_1020.pdf' })`) timed out at 5 seconds, yet it passes in 125 ms on a laptop, under UTC and the C locale, and with the suite run at background CPU priority.

## Decision

`asyncUtilTimeout` in `frontend/src/test-setup.ts` is 10 seconds, and `testTimeout` in `frontend/vite.config.ts` is 30 seconds, so a slow lookup still fails with Testing Library's message naming what was missing.

## Rejected

- A longer wait on that one test only: the next screen's first lookup on a busy runner would fail the same way, and one shared setting is easier to reason about.
- Retrying failed tests in CI: it hides real failures and doubles the time of a broken run.
- Slimming the shell in tests (mocking the rail): the tests would stop rendering what users see.

## Consequences

A real failure takes up to 10 seconds to report instead of 5. The suite's time on a passing run does not change.
