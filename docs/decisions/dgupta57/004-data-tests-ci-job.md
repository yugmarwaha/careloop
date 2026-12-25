# 004: Run the data tests in their own CI job

- **Date:** 2026-11-28
- **Status:** Accepted; its cache key is changed by `dgupta57/005`, the cache is removed by `ymarwaha/012`, and the job is merged into `python-tests` by `ymarwaha/017`
- **Checkpoint:** DT4CP1

## Context

The `data/` tests check that the committed documents and labels match what `generate.py` makes, that every quote is on its page, and that every label passes the backend's `check_fact`. Without CI, a change to the `Fact` schema, or a document edited without regenerating the labels, could reach `main` unnoticed. The existing Python jobs, `python-lint` and `backend-tests`, belong to Samarth (ST5CP1) and look only at `backend/`.

## Decision

A `data-tests` job in the `test` stage, after `backend-tests` in `.gitlab-ci.yml`. It runs in `python:3.12-slim`, installs `data/requirements.txt` and ruff, then runs `ruff check .` and `pytest -q` from `data/`. It has its own pip cache keyed on `data/requirements.txt`, and it runs whenever `data/tests/` has a test file. Before committing, the same script was run in that image and passed.

## Rejected

- **Add the data checks to `python-lint` and `backend-tests`.** They are Samarth's jobs, and the backend's cache key would not refresh when a data package changes.
- **A separate `data-lint` job in the `lint` stage.** It would install the same packages twice for one fast ruff check.
- **Run the job only when `data/` changes (`rules: changes`).** The tests import `backend/app`, so a schema change in the backend must run them too. On a branch pipeline with no merge request, `changes` also compares against nothing useful.
- **Skip the comparison with the committed files in CI.** That is the check that catches stale documents and labels.

## Consequences

A change to `backend/app/facts.py` or `backend/app/validation.py` that breaks the labels fails `data-tests`, as intended. The fix is in the labels or in `generate.py`, not in the test. The committed PNG scans are compared by pixels, because Pillow's zlib differs between macOS and Linux (see `003`). If a pinned drawing package is upgraded, regenerate and commit the documents in the same merge request, or this job fails.
