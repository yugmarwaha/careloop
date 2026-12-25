# 005: Install the backend's requirements for the data tests

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT4CP1

## Context

The `data/` tests import `backend/app` to check the labels with the real `Fact` schema and `check_fact`. `data/requirements.txt` listed its own `pydantic>=2.7`, while the backend gets pydantic through `fastapi` and `pydantic-settings`. The two installs could resolve different pydantic versions, and the labels would then be checked against a version the backend does not run.

## Decision

`data/requirements.txt` includes `backend/requirements.txt` with `-r ../backend/requirements.txt` and names no backend package itself. It adds only the packages that draw and read the documents. The `data-tests` cache key in `.gitlab-ci.yml` covers both files, so a backend dependency change refreshes it. This changes the cache key described in `004`.

## Rejected

- **Pin pydantic to the same version in both files.** The backend has no pydantic line to match, and two pins still have to be kept in step by hand.
- **Import nothing from the backend and copy the schema into `data/`.** That brings back the drift the import was meant to prevent (see `002`).
- **Install the backend as a package (`pip install -e backend`).** The backend has no package metadata, and adding it is a bigger change than this needs.

## Consequences

The data tests run on exactly the packages the backend lists, so a backend upgrade that breaks the labels shows up in `data-tests`. The job now also installs the backend's other packages (FastAPI, SQLAlchemy, google-genai and the rest), which makes a cold install slower. The pip cache covers it after the first run.
