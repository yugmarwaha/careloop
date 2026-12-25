# 002: mypy in the python-lint job, reading the installed packages

- **Date:** 2026-11-23
- **Status:** Accepted; packages now install with uv instead of a pip cache (`ymarwaha/012`)
- **Checkpoint:** ST5CP1

## Context
ruff finds style and some bugs, but not wrong types, such as passing a `str | None` where a `str` is needed. Type checking only finds those if mypy can see the types of FastAPI, SQLAlchemy, Pydantic and the Gemini SDK.

## Decision
- `mypy` runs in the `python-lint` CI job, after `pip install -r backend/requirements.txt`, so it reads every package's own type information.
- `mypy` is in `requirements.txt`, and its settings are in `backend/pyproject.toml`: it checks `app`, `migrations` and `tests`, with the Pydantic plugin, which knows `Settings()` fills its fields from the environment.

## Rejected
- **mypy alone, with `ignore_missing_imports`.** Every third-party value would be `Any`, so most real mistakes would pass.
- **Type stubs pinned separately in CI.** A second dependency list that drifts from the one the app runs with.
- **Leaving `tests` out.** Tests call the same interfaces; a test that calls a function wrongly should fail lint, not pass by accident.

## Consequences
The lint job installs the backend packages, which the pip cache keeps fast. Run `.venv/bin/mypy` before pushing.
