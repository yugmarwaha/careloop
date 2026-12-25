# 005: The smoke test creates its own uploader instead of assuming user 1

- **Date:** 2026-11-24
- **Status:** Accepted
- **Checkpoint:** fix to YT5CP1 after ST4CP2

## Context
`documents.uploaded_by` became a foreign key to `users` in ST4CP2. The smoke test, merged before it, stored a document with `uploaded_by=1` in an empty database, so the `smoke-test` job on `main` failed with a foreign-key violation. Each MR had passed on its own.

## Decision
The smoke test creates a synthetic uploader (`smoke@clinic.example`) with a password hash that is not valid, so nobody can sign in as it, and uses that user's id.

## Rejected
- **Drop or loosen the foreign key.** Every document must have a real author for the audit log.
- **Run the seed first and use its nurse.** It ties the smoke test to the seed's users and needs `SEED_PASSWORD` in CI.
- **Keep assuming id 1.** It depends on data nobody promised to create.

## Consequences
A test that needs a row creates it. Merge-order failures like this one are caught only on `main`; GitLab's merged-results pipelines would catch them before merging.
