# 018: A portal account for each seeded patient, and one for the demo's current copy

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** PP14 (`docs/plans/patient-build-plan.md`)

## Context
The portal (`raggarwal24/015`) needs patients who can sign in, for the demo and for trying it by hand. Portal accounts are users the admin makes through `POST /admin/users`. A user is never deleted, keeps its patient for good, and its email stays taken after it is deactivated. A new user's password needs at least 12 characters, but `python -m app.seed` gives the staff any seed password, and `.env.example`'s placeholder had 9. Trying the seed against the local stack also showed that `seed_app.py` printed the server's 422 whole, and FastAPI's 422 echoes each field's input, so a refused portal account printed the seed password.

## Decision
- **`seed_app.py` gives each seeded patient a portal account,** through `POST /admin/users` as the admin, like every other step of the seed: `<mrn>@patient.example` (`patient.example`, like `clinic.example`, is reserved for examples), named as the patient, with the seed password. A patient who has an account already, even deactivated, keeps it, so a second run adds none and an admin's deactivation stands.
- **The demo's current copy has the only active portal account among the copies.** Since an account cannot move to another patient, `next` makes the next copy its own account (`demo-NN@patient.example`) and then deactivates the shown copy's, in the order it already assigns before it hides, so an interrupted `next` finishes when run again. `prepare` gives the copy it shows an account. Each command prints the email to sign in with.
- **A seed password under 12 characters seeds everything but the portal accounts,** and says so once. `.env.example`'s placeholder is now long enough.
- **A refusal is reported by field and message only.** `seed_app._reason` drops what a 422 echoes back.

## Rejected
- **One fixed demo email, its account moved between copies.** It would need an endpoint to change a user's patient, which `015` keeps fixed so an account can never read another record.
- **Refusing a short seed password outright.** The VM's and teammates' databases were seeded with whatever password they have, and `app.seed` never changes one, so the whole seed would stop working there.
- **A separate portal password.** One more secret to share for the demo, for no gain: the portal accounts hold synthetic data, as the staff accounts do.
- **Making the accounts in `app.seed`.** It makes users only, before any patient exists; patients come from `seed_app.py` through the API.

## Consequences
- After seeding, `syn-00001@patient.example` to `syn-00008@patient.example` sign in to the portal with the seed password, if it has 12 characters or more.
- Each demo round leaves one deactivated portal account behind, which the admin screen lists.
