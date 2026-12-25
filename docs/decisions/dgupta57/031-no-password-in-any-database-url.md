# 031: No committed database URL carries a password

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** DT8CP2

## Context

`010` took the password out of `EVAL_DATABASE_URL` after `secret_detection` reported it as a Critical "Password in URL". Five strings of the same shape were left, all older than any commit the job has scanned, so no report lists them yet: the `DATABASE_URL` sample in `.env.example` (`change_me`), the example in the comment on `Settings.database_url`, and the URLs three test files set as `DATABASE_URL` (`test`). A merge request that edits any of those lines, or a scan of the full history, would list them as Critical, and rubric R21 would need each explained.

## Decision

All five are written without a password. The sample needs none: the local database in `backend/README.md` runs with `POSTGRES_HOST_AUTH_METHOD=trust`, and Docker Compose builds its own `DATABASE_URL` from `POSTGRES_PASSWORD`. The tests never connect, so their URLs only need to parse. The comment on `Settings.database_url` says a password goes in `.env` only. A grep of the tracked files, `ai_log/` aside, for a scheme, then a user and a password with no `$`, then `@`, matches nothing.

## Rejected

- **Fill `DATABASE_URL`'s password from `POSTGRES_PASSWORD`, as `eval_database_url()` does.** No setup needs it: the local database trusts every connection and Compose writes the whole URL. It would add a rule to the running app's settings that only a hand-built, password-protected local database would use.
- **Explain the five in the threat model and leave them.** They protect nothing, and changing them costs five lines, while an explanation has to be kept true as the scans change.
- **Build the test URLs with `URL.create(...)`, as `010` did.** These tests need no password at all, so leaving it out is simpler.

## Consequences

A teammate whose local database needs a password writes it into the URL in their own `.env`, which is never committed. `S7` in `docs/threat-model.md` records the change.
