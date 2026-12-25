# 012: One pipeline per push, every job at once, and uv instead of a package cache

- **Date:** 2026-11-28
- **Status:** Accepted. Supersedes the package caches in `ymarwaha/008`. `ymarwaha/017` merges four jobs into two and cancels replaced pipelines.
- **Checkpoint:** none (pipeline speed)

## Context
Pipelines took 3 to 5 minutes, with jobs waiting up to 2 minutes for a runner. Three causes, read from the job logs of the last six pipelines:

- A push to a branch with an open merge request ran the whole pipeline twice. Every job's `exists` rule also matches merge request events, so GitLab made a branch pipeline and a merge request pipeline for the same commit, doubling the load on the shared runners.
- The pip and npm caches never worked. Every job logged `Cache file does not exist`: the shared runners have no cache server, so a cache made on one runner is never seen by the next job. Each Python job spent 30 to 35 seconds downloading the backend's packages.
- The stages ran one after another. The tests waited for lint, and secret detection waited for the tests, though no job uses another's output.

## Decision
- `workflow: rules` drops merge request pipelines. The branch pipeline still runs every job: the smoke test's rule `$CI_OPEN_MERGE_REQUESTS` holds there, and the SAST and secret-detection templates run only in branch pipelines anyway. GitLab shows the branch pipeline on the merge request.
- Every job has `needs: []`, so all of them start at once. The stages stay, so the course's `lint` and `test` stages still each hold real checks; they only group jobs now.
- Python jobs install with `uv pip install --system`, in a shared `.python` job: 6 seconds for the backend's packages against 16 for pip on the same image locally. The cache settings are removed, because they never took effect.

No check is removed, skipped or weakened: the same jobs run the same commands.

## Rejected
- **A cache server for the runners.** Course staff run the runners; we cannot add one.
- **A prebuilt image with the packages installed.** Fastest, but a second thing to rebuild and push whenever `requirements.txt` changes, and a registry to manage.
- **Keep merge request pipelines and drop branch pipelines.** The security templates skip merge request pipelines unless told otherwise, so the scans would stop running on branches.
- **Merge python-lint and backend-tests into one job.** It saves one install, but the course asks for jobs in both the `lint` and the `test` stage.

## Consequences
- A pipeline now takes about as long as its slowest job, the smoke test (about 2 minutes), on branches with an open merge request, and about a minute elsewhere.
- A job that does need another's output must name it in `needs`.
- The smoke test still builds its images from scratch each time; caching Docker layers would need a registry.
