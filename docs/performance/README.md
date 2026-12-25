# performance

What we measured, what we changed to make CareLoop or its pipeline faster, and how much it helped. Each change keeps its numbers from before and after, so a later change can be compared against them.

The reasons and the options we rejected live in the decision records; these files link to them instead of repeating them.

| File | What it covers |
|---|---|
| [`ci-pipeline.md`](ci-pipeline.md) | The GitLab pipeline: how long each job takes, why, and each change to it. Also how to measure it again. |
| [`app.md`](app.md) | Choices in the app itself that bound how much work a request or a screen does, such as how often the document list reloads. |

## Log

Newest first. Times are wall-clock for one pipeline or one action, measured as the linked file says.

| Date | Area | Change | Before | After | Record |
|---|---|---|---|---|---|
| 2026-11-30 | CI | A new push cancels the branch's older pipeline; 9 jobs merged into 7 | Jobs waited 100 to 170 s (median) for a runner, up to 15 min; 40 pipelines in 12 hours | To be measured after the next push | [`ymarwaha/017`](../decisions/ymarwaha/017-fewer-jobs-and-cancel-old-pipelines.md) |
| 2026-11-28 | CI | One pipeline per push, every job starts at once, uv instead of a cache that never worked | 3 to 5 min per pipeline, each push run twice with an open merge request | Measured locally: Python install 16 s to 6 s. Pipeline: to be measured after the next push | [`ymarwaha/012`](../decisions/ymarwaha/012-faster-pipeline.md) |
| 2026-11-28 | App | The Documents tab reloads every 2 s only while a document is Queued or Reading | (new screen) | No requests while nothing moves | [`ymarwaha/010`](../decisions/ymarwaha/010-document-status-polling.md) |
| 2026-11-24 | CI | Smoke test only on `main` and branches with an open merge request; pip and npm caches | Smoke test on every push | Plain pushes skip the 2-minute smoke test. The caches turned out never to work (see 2026-11-28) | [`ymarwaha/008`](../decisions/ymarwaha/008-smoke-test-and-ci.md) |

## Add an entry

When a change is made for speed:

1. Measure before you change anything, the way `ci-pipeline.md` or `app.md` says.
2. Make the change, and record the reason and the rejected options in your folder in `docs/decisions/`.
3. Measure again the same way, add a row to the log above, and update the numbers in the area's file.
