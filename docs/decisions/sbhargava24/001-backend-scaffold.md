# 001: One Settings class, an engine built on first use, Alembic reading DATABASE_URL

- **Date:** 2026-11-21
- **Status:** Accepted
- **Checkpoint:** ST4CP1

## Context
Every part of the backend needs configuration (the database, the model provider, Redis), and tests and tools import the app without a database. Configuration spread over modules drifts, and an engine made at import time needs a database just to run a test.

## Decision
- Every environment value is a field of one `Settings` class (`app/config.py`, pydantic-settings), read from `.env` locally and from the container's environment in Compose. `get_settings()` caches it.
- `DATABASE_URL` has no default, so a missing value fails at start instead of connecting somewhere unexpected.
- `get_engine()` builds the engine on first use, not at import.
- Alembic's `env.py` reads the URL from `Settings`, so the app and its migrations can never point at different databases.

## Rejected
- **`os.environ` reads where each value is used.** No single list of settings, and no types or validation.
- **A default `DATABASE_URL` for convenience.** A typo would silently use the wrong database.
- **An engine at import time.** Importing the app for a unit test or for `mypy` would need a database.
- **The URL in `alembic.ini`.** A second copy of the connection string, and a place a password could be committed.

## Consequences
A new setting is one field in `Settings` plus a line in `.env.example`. Tests set `DATABASE_URL` to a placeholder and clear the `get_settings` cache (`tests/conftest.py`).
