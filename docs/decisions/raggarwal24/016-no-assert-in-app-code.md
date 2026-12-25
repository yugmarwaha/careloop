# 016: No `assert` in app code, checked by ruff

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** PP1 to PP5 (merge request !118, `docs/plans/patient-build-plan.md`)

## Context
The pipeline's SAST scan (`semgrep-sast`) reported six findings on !118:
- **Four `assert`s (bandit B101).** `portal.py` added two (a stored fact's id, and the portal account's patient). `fact_review.facts_out` and `timeline.timeline` already had the same check on a fact's id. Python removes `assert` when run with `-O`, so the check would vanish and the code would go on with `None`.
- **"SSRF" at `frontend/src/api/client.ts:44`** (`nodejs_scan` rule 918). `request()` calls `fetch` with the constant `BASE` and a path written in the code, in the user's browser. SSRF is a server making requests an attacker chooses, and no server code builds this URL. A false positive, already on `main`.
- **A non-literal `RegExp` at `frontend/src/evidence.ts:20`** (`detect-non-literal-regexp`, ReDoS). `findQuote` passes every word of the quote through `escapeRegExp` and joins them with `\s+`. The pattern is then literal words separated by runs of spaces, which cannot backtrack catastrophically. A false positive, already on `main`.

Nothing stopped a new `assert` before the scan, which runs only in CI and does not fail the pipeline.

## Decision
- **App code raises instead of asserting.** `Fact.stored_id` gives a stored fact's id, or raises `ValueError` for a fact not saved yet. `portal.py`, `fact_review.py` and `timeline.py` use it. `GET /portal/me` answers 404 if the account's patient is missing, which the foreign key already rules out.
- **Ruff checks it.** `backend/pyproject.toml` turns on `S101` (flake8-bandit's B101) for everything but `tests/`, where pytest needs `assert`. `ruff check .` in `python-lint` now fails on a new one, before the scan.
- **The two frontend findings stay as they are,** and this record says why each is a false positive.

## Rejected
- **`# nosemgrep` on the four lines.** It hides the finding and keeps the check that `-O` removes.
- **Changing `client.ts` or `evidence.ts` to quiet the scanner.** `fetch` with a code-built path is how the frontend calls its own API, and `findQuote` needs one pattern for "any run of spaces" between the words. A rewrite would add code to answer a rule that does not apply.
- **All of flake8-bandit (`S`).** Most of its rules duplicate the SAST scan, and it would flag the tests' fixed passwords. B101 is the only one the scan reported for the backend.

## Consequences
- The backend has no SAST finding left. The two frontend findings will still show on every merge request until someone dismisses them in GitLab, which the free tier cannot do; this record is the answer to a reviewer who asks.
- A type narrowing that used `assert x is not None` now needs an `if` that raises, or a helper like `stored_id`.
