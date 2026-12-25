# 010: The evaluation's database URL carries no password; it comes from `POSTGRES_PASSWORD`

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT7CP1

## Context

The secret-detection job on MR !39 reported six Critical "Password in URL" findings: the sample `EVAL_DATABASE_URL` in `.env.example`, the same URL in an error message in `backend/evaluation/database.py` (`008`), and test URLs such as `careloop:secret@`. None was a real credential, but rubric R21 needs every high or critical finding on `main` fixed or explained, and a finding that is always there trains everyone to ignore the next one.

## Decision

`EVAL_DATABASE_URL` is written without a password. `eval_database_url()` fills it in from `POSTGRES_PASSWORD`, the variable `docker-compose.yml` already sets the database's password from, so it is written once. A password in the URL still wins, for a database outside Compose. Tests build URLs that need a password with `URL.create(...)`, so no `user:password@` string is in the source. Checked with the job's own pattern over the branch's diff: no match.

## Rejected

- **Explain the findings in the threat model as placeholders.** True today, but the findings stay Critical on every pipeline, and the next real password in a URL would look the same.
- **Allowlist these files in the secret-detection rules.** It would hide a real password added to them later.
- **`PGPASSWORD`, which psycopg reads on its own.** A third name for the same password; `POSTGRES_PASSWORD` is already in `.env.example` for Compose.
- **Build the URL from separate host, port and user settings.** Four variables where one URL is clearer, to move only the password.

## Consequences

Changing the Compose password in `.env` also changes the evaluation's. A run with `POSTGRES_PASSWORD` unset connects with no password and fails at `prepare` with the server's error. The `DATABASE_URL` sample in `.env.example` still has `change_me` in its URL; the scan does not flag it because it is older than the scanned commits, and it is left for DT8CP2. `031` took it out, with four more of the same shape.
