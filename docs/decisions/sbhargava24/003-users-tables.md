# 003: Users with one role, access through assignments, and seed users from a script

- **Date:** 2026-11-24
- **Status:** Accepted
- **Checkpoint:** ST4CP2

## Context
CareLoop has three roles (nurse, clinician, admin). Staff may see only their own patients, and the documents and corrections a user made must keep their author. Every teammate needs the same users to sign in with, without a password in the repository.

## Decision
- `users` (`app/users.py`) has one `role`, stored as a VARCHAR holding the enum's value. Emails are stored stripped and lowercase, so the unique constraint also stops "A@x" next to "a@x".
- Users are deactivated (`is_active`), never deleted, so `documents.uploaded_by` and later corrections keep their author.
- `patient_assignments` is the pair (user, patient) as its primary key: a nurse or clinician reaches a patient only through a row there, and the same grant cannot be stored twice.
- The column helpers (`enum_column`, `created_at_column`) moved to `app/database.py`, so `users.py` and `tables.py` share them without importing each other.
- `python -m app.seed` adds one synthetic user per role at `clinic.example`, with the password from `SEED_PASSWORD`. It skips users that exist, so it can run again, and refuses to run without a password.

## Rejected
- **A native PostgreSQL enum.** Adding a role would need a migration that alters the type.
- **Several roles per user.** No screen needs it, and every access check would get harder.
- **Deleting users.** It would break the author of every document they uploaded.
- **Seed users in a migration, or a password in the code.** The repository would hold a working password.

## Consequences
An admin manages access by adding and removing assignments. The seed is safe to run on every start.
