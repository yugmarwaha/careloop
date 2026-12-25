# 006: Put the evaluation harness in `backend/evaluation/`, beside `app/`

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT7CP1

## Context

The course wants a script in `eval/` that runs every case against the real model and writes `eval/results.json` (requirements.md, T7). The cases go through CareLoop's real pipeline: reading in `app/reading.py`, the conflict rules, the summary in `app/summary.py`, and evidence search. All of these are Python in `backend/app/` and take a database session and a `ModelClient`. So the harness has to import `app`, and its code needs lint, type checks and unit tests like the rest of the backend.

## Decision

The harness is a package at `backend/evaluation/`, a sibling of `app/`. `eval/run_eval.py` is a thin script that calls it. It uses the backend's virtual environment and its ruff, mypy (`"evaluation"` in `files` in `backend/pyproject.toml`) and pytest settings. Its tests are `backend/tests/test_eval_*.py`, which run in the existing `backend-tests` job with the fake model. `backend/.dockerignore` lists `evaluation`, so the image the API and worker run from does not carry it.

## Rejected

- **`backend/app/evaluation/`.** `app/` is the running application, and the Dockerfile's `COPY . .` ships all of it. Evaluation code would then be importable in production, and it creates and drops a database.
- **Everything in `eval/`.** That folder would need its own requirements, lint, type and test settings, and its own CI job, just to import `backend/app` across folders. The `data/` folder already pays that cost (`dgupta57/004`, `005`), and here it buys nothing.
- **A standalone script that calls the HTTP API.** It would test more of the stack, but it needs a running API and worker and a signed-in user. It also could not reach what scorers need that the API does not expose, such as the sentences a summary's citation check dropped.

## Consequences

A scorer for a new case type is one module in `backend/evaluation/`, checked by the same CI as `app/`. The harness can call any function in `app/`, so the evaluation runs the same code as production. It does not cover the HTTP layer, which the API tests cover. To ship evaluation code in the image later, remove the line from `.dockerignore`.
