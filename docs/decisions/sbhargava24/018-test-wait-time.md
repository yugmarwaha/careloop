# 018: Frontend tests wait up to 5 seconds for what they look for

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** none (fixes `main`, which failed after `!59` and `!60` merged)

## Context
Pipeline 1851661 on `main` failed in `frontend-tests`, so `build-images` and `deploy` were skipped and `!59` never reached the VM. The test was `DocumentsPage.test.tsx` "opens on Documents and lists the patient's documents, newest first": `findByRole('link', { name: 'labs_1020.pdf' })` found nothing. No frontend file had changed since the last green pipeline on `main` (a6c94bc), and `!62`, which adds only logs, failed the same way.

The test takes 67 ms on a laptop and took 1290 ms in CI, where every job runs on one shared runner (#21202) that was queueing jobs for up to an hour. Testing Library's `findBy` and `waitFor` give up after 1 second. With that budget cut by the same factor of 19, to 50 ms, the full suite on a laptop fails this one test with the same error; at 263 ms, the factor applied to 5 seconds, all 127 pass. The same CI log has tests in `AdminPage`, `PatientWorkspace` and `auth` taking 1.1 to 1.6 s, so any of them could fail next.

## Decision
- **`configure({ asyncUtilTimeout: 5000 })` in `src/test-setup.ts`**, which runs before every test file, so every `findBy` and `waitFor` waits up to 5 seconds. One setting covers every test, now and later.
- **`testTimeout: 15000` in `vite.config.ts`**, above the wait, so a lookup that fails reports what it could not find instead of Vitest's bare timeout.

## Rejected
- **A `{ timeout }` on the one failing lookup.** It fixes tonight's failure and leaves the other slow tests to fail one at a time, each costing a pipeline and a skipped deploy.
- **Retrying failed tests (`retry` in Vitest).** It hides real failures that happen only sometimes, which is what a race in a screen looks like.
- **Waiting for a less busy runner, or a project runner.** The runner is shared by the course; we cannot change its load, and a test should not depend on it.
- **Fake timers to make rendering instant.** The delay is the runner's CPU, not a timer in the app, so fake timers would not remove it.

## Consequences
- A test that really fails now takes up to 5 seconds per failed lookup to say so. That costs time only on a red run.
- A screen that becomes slow is no longer caught by the 1-second limit. No test was meant to measure speed, and none does.
