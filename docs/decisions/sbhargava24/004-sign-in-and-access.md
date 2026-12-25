# 004: Server-side sessions, Argon2id, and one module that decides access

- **Date:** 2026-11-24
- **Status:** Accepted
- **Checkpoint:** ST4CP3

## Context
Every request must prove who sent it, and every route must apply the same access rules. The app holds clinical documents, so a stolen database copy or a guessed patient id must not open anything.

## Decision
- Signing in starts a server-side session: a random 32-byte token in a cookie that is HttpOnly, SameSite=Strict and Secure. `user_sessions` stores only the token's SHA-256 hash. Logging out deletes the row; a session ends at `expires_at` (`SESSION_HOURS`, 12 by default) or as soon as its user is deactivated.
- Passwords are hashed with Argon2id (`app/passwords.py`). An unknown email costs one hash check like a known one, so answer times do not show which emails exist, and every failed sign-in gets the same message.
- `app/auth.py` is the only module that reads the cookie, the role or the assignments. Routes declare `CurrentUser` (401), `require_role(...)` (403) or `require_patient_access` (403 for an admin, 404 for staff without an assignment).
- An unassigned patient answers 404, the same as a patient that does not exist, so ids cannot be probed. An admin gets 403: admins manage users and never reach clinical content.
- `SESSION_COOKIE_SECURE=false` exists only for a site served over plain HTTP.

## Rejected
- **JWTs in the browser.** A token cannot be revoked before it expires, so logout and deactivation would not take effect at once.
- **Storing the token itself.** A copy of the table would let anyone sign in.
- **bcrypt.** Argon2id is the current OWASP recommendation and also resists GPU attacks by needing memory.
- **403 for an unassigned patient.** It would confirm the patient exists.
- **Checks written in each router.** One forgotten check would open a route; one module keeps the rule in one place.

## Consequences
Every new patient route adds one dependency. Sessions cost one indexed lookup per request.
