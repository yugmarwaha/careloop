# CI pipeline

How long the GitLab pipeline takes, where the time goes, and what we changed. The pipeline is `.gitlab-ci.yml`; the course rules for it are in `requirements.md`, T5 (no check may be removed, skipped or weakened).

## Where the time goes (2026-11-28, before the change)

Read from the job logs of the last six pipelines (1847607 to 1847628). Seconds are the job's own run time; queued is how long it waited for a runner.

| Job | Stage | Run time | Queued, worst seen | What it spends the time on |
|---|---|---|---|---|
| `smoke-test` | test | 124 to 163 s | 142 s | Building the API and web images with Docker, then starting the stack |
| `backend-tests` | test | 69 to 84 s | 70 s | Installing the backend's packages (about 30 s), then 357 tests (about 36 s) |
| `python-lint` | lint | 59 to 73 s | 52 s | Installing the packages (about 35 s), then mypy (about 29 s) |
| `data-tests` | test | 48 to 53 s | 89 s | Installing the backend's packages again, then the data tests |
| `semgrep-sast` | test | 39 to 51 s | 3 s | The SAST scan |
| `frontend-tests` | test | 20 to 37 s | 139 s | `npm ci`, then Vitest |
| `typescript-typecheck` | lint | 23 to 29 s | 52 s | `npm ci`, then `tsc` |
| `frontend-lint` | lint | 20 to 24 s | 71 s | `npm ci`, then ESLint |
| `secret_detection` | secret-detection | 12 to 13 s | 14 s | The secret scan |

A whole pipeline took 170 s on a branch with no merge request, and 236 to 294 s on `main` or a branch with one.

### Why

1. **Every push ran twice.** With an open merge request, GitLab made a branch pipeline and a merge request pipeline for the same commit, because every job's `exists` rule also matches merge request events. Twice the jobs on the shared runners is why jobs waited up to 142 s.
2. **The caches never worked.** Each job logged `Cache file does not exist`. The shared runners have no cache server, so a cache saved on one runner is not there for the next job. Every Python job downloaded all its packages again.
3. **The stages waited on each other.** `test` started only after every `lint` job finished, and `secret-detection` only after every `test` job, though no job reads another's output. A pipeline was the sum of its slowest job in each stage: about 72 + 160 + 13 seconds.

## What we changed (2026-11-28)

| Change | Where | Effect |
|---|---|---|
| Drop merge request pipelines with `workflow: rules`. The branch pipeline runs every job, the smoke test and both scans included. | top of `.gitlab-ci.yml` | One pipeline per push, half the runner load. |
| `needs: []` on every job. | every job, and the `.python` and `.frontend` templates | All jobs start at once. A pipeline takes as long as its slowest job. |
| Install Python packages with `uv pip install --system` instead of pip, and remove the cache settings. | `.python` template, used by `python-lint`, `backend-tests` and `data-tests` | Measured on `python:3.12-slim` locally: 16 s with pip, 6 s with uv, uv itself included. |

The reasons, and the options we rejected (a runner cache server, a prebuilt image, keeping merge request pipelines instead), are in [`ymarwaha/012`](../decisions/ymarwaha/012-faster-pipeline.md).

### After

| Measure | Expected | Measured |
|---|---|---|
| Pipeline, branch with an open merge request | about 2 min (the smoke test) | to be measured after the next push |
| Pipeline, branch with no merge request | about 1 min (`backend-tests`) | to be measured after the next push |
| Pipelines per push | 1 | to be checked after the next push |

Fill in the measured column, and add a row to the log in [`README.md`](README.md), after the first pipeline runs with this change.

## Waiting for a runner (2026-11-30)

The 26 green pipelines from 2026-11-29 15:46 to 2026-11-30 00:05 (GitLab's jobs API, `duration` and `queued_duration`):

| Job | Runs (median) | Waits for a runner (median, max) |
|---|---|---|
| `smoke-test` | 173 s | 154 s, 902 s |
| `backend-tests` | 74 s | 100 s, 836 s |
| `semgrep-sast` | 51 s | 88 s, 758 s |
| `frontend-tests` | 33 s | 140 s, 875 s |
| `data-tests` | 22 s | 118 s, 875 s |
| `secret_detection` | 11 s | 169 s, 914 s |

The jobs got no slower; they wait. The shared runners serve the whole course, and we ran 40 pipelines in those 12 hours on 14 branches, some pushed five times, each asking for 9 runner slots and each running to the end even after a newer push replaced it.

What changed (`ymarwaha/017`): a new push cancels the older pipeline on the same branch (`workflow: auto_cancel`, with every check job `interruptible`), `frontend-lint` now also runs the type check (one `npm ci` instead of two), and `python-tests` runs the backend's and the data's tests after one install. A pipeline now asks for 7 slots. The smoke test, SAST and secret detection are unchanged.

## Failures that are not ours (2026-11-28)

Pipeline 1848076's `typescript-typecheck` failed before it ran: the runner could not clone the repository from `git.doit.wisc.edu` (a 2-minute connection timeout, exit code 128). Each job now tries the clone up to 3 times, and a job that fails for a runner or GitLab reason runs again up to twice. A failed check is never retried (`ymarwaha/016`).

## What is still slow

- **The smoke test builds its images from scratch** every time, about 2 minutes. Reusing Docker layers would need an image registry for the cache.
- **mypy checks every file every time** (about 29 s). Its cache is a folder, which the runners cannot keep between jobs either.

## Measure it

The GitLab API gives every job's run time and queue time. Signed in to GitLab, open the project's **Pipelines** page and run this in the browser console:

```js
const p = encodeURIComponent('cdis/cs/courses/aicoding/fa26/student-repos/final-project/project-31-mentis')
for (const pl of await fetch(`/api/v4/projects/${p}/pipelines?per_page=6`).then(r => r.json())) {
  const d = await fetch(`/api/v4/projects/${p}/pipelines/${pl.id}`).then(r => r.json())
  const jobs = await fetch(`/api/v4/projects/${p}/pipelines/${pl.id}/jobs?per_page=50`).then(r => r.json())
  console.log(pl.id, pl.ref, `${d.duration}s`, jobs.map(j => `${j.name} ${Math.round(j.duration)}s (queued ${Math.round(j.queued_duration)}s)`).join(', '))
}
```

To see where a job spends its time, open the job's log: each line has a timestamp, so the gap between two commands is how long the first one took.

To time the Python install locally, from the repository root, with Docker running:

```bash
docker run --rm -v "$PWD/backend:/b:ro" python:3.12-slim sh -c 's=$(date +%s); pip install --quiet uv && uv pip install --system --quiet ruff -r /b/requirements.txt; echo "$(( $(date +%s) - s ))s"'
```

## December 26, 2026 – Run frontend checks concurrently

ESLint and TypeScript read the same sources independently after one install.
The GitLab job starts ESLint in the background and waits for both exit codes.
Either failure fails the job. No extra runner is needed.

Local wall time in seconds, with dependencies installed and `npm run typecheck -- --force`
to prevent incremental TypeScript skips, alternating the order of the two variants.

| Execution | Three runs | Median |
|---|---|---:|
| Sequential | 4.062, 3.564, 3.632 | 3.632 |
| Concurrent | 3.098, 2.685, 2.538 | 2.685 |

This is a 26% local reduction for the two checks. It excludes runner wait time
and installation. Actual GitLab performance and memory impact remain unmeasured.
