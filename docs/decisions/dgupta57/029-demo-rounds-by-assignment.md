# 029: Switch demo rounds by assignment, with the current copy read from the API

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** DT11CP1

## Context

Decision `028` gives each expo round its own copy of SYN-00006, `DEMO-01` and so on. The copies have to be read by the model before the expo, because reading takes about half a minute a document and a round is 10 minutes. But the nurse and the clinician should see only the copy for the round in progress. `create_patient` assigns the creator (`backend/app/patients.py`), so every copy the nurse makes is on her list. Between rounds someone has to switch copies, quickly, from any team member's laptop.

## Decision

`data/demo.py` has two commands, run from a laptop through the API with the seed users, like `seed_app.py` (decision `027`).

- `prepare --count N` makes the copies from the current one up to `DEMO-N`. It assigns both staff to each one, uploads its discharge summary and lab report, and waits until they are read. Then it takes both staff off every copy except the current one. The prescription is not uploaded: the presenter uploads it live, and it brings the C1.
- `next` assigns both staff to the following copy and checks that its documents are read. Only then does it take both staff off the current copy. It refuses after the last copy and changes nothing.
- The current copy is the lowest-numbered DEMO copy that both the nurse and the clinician are assigned to. Each command reads it from `GET /admin/patients` and each copy's `GET /admin/patients/{id}/assignments`. Copies below it have been shown and are never changed again. If copies exist but none is current, both commands refuse and say to assign one on the admin screen.
- Unassigning goes through `DELETE /admin/patients/{id}/assignments/{user_id}`, and 409 (not assigned) counts as done. `all_patients`, `assignees` and `ensure_unassigned` are in `seed_app.py`, beside `ensure_assigned`, so both scripts share one set of API calls.

## Rejected

- **Keep the current round in a state file on the laptop.** The round would then depend on which laptop ran the last command. The file could also disagree with the server after a failed run or a change on the admin screen. The assignments are already the state the presenter sees.
- **Mark shown copies with a name or a flag.** Patients have no field for it, and adding one changes the schema for the demo's sake.
- **Hide the current copy first, then assign the next one.** A run interrupted between the two leaves no copy assigned, so the next run can't tell where the demo is. In the chosen order, an interruption leaves two copies assigned, and running `next` again finishes the move.
- **Have `next` make the following copy when the pool runs out.** The presenter would wait about a minute for the model between rounds, and the upload limit could refuse it at the worst moment. `next` refuses instead, and the message gives the `prepare` command.
- **Leave every copy assigned and tell the presenter which one to open.** Seven patients with the same name on the list invite a wrong click during a live demo.

## Consequences

Any team member with `SEED_PASSWORD` can run `next` from their own laptop, and it moves the demo to the same place. Each `prepare` and `next` writes assignment entries to the audit log, as an admin's clicks would.

Each copy uploads two documents as the seed nurse. The nurse can upload 50 files a day, so preparing 10 copies and showing 7 rounds uses 27 of the expo day's 50 if both happen that day. Prepare the pool the day before. A document that ends Failed on a hidden copy is reported. The presenter retries it on the copy's Documents tab once `next` has made it current.
