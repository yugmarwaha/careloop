# 023: Conflict review is its own module beside fact review, and shares fact review's helpers

- **Date:** 2026-12-01
- **Status:** Accepted; the optional dismiss note and the final decision are superseded by `ymarwaha/021`
- **Checkpoint:** DT4CP6

## Context

Clinicians need to list a patient's conflicts, resolve one with a note, and dismiss one, and each decision goes in the audit log (`docs/specs/conflicts.md`, API). Fact review (`RT4CP4`) already solves most of the same problems: refusing a repeated decision, cleaning a note, capping its length, and showing a fact the way the review screen does. Four questions came up: where the code lives, what it shares with fact review, which decisions can be made, and how its locks fit the ones `detect_conflicts` already takes.

## Decision

- **`backend/app/conflict_review.py`**, beside `fact_review.py`, holds `resolve`, `dismiss` and the conflict endpoints. `conflicts.py` keeps the table, the pure rules and `detect_conflicts`, so the rules stay free of HTTP and audit code. This follows the split between `facts.py` and `fact_review.py`.
- **Shared helpers come from `fact_review.py`, never copied:** `ReviewRefused` (409 when the record's state is the reason, 422 when the request is), `clean_note`, `NOTE_MAX`, `FactOut` and `facts_out`. Every fact on the conflicts screen therefore has the same shape as on the fact review screen, and loads in one query.
- **Only an open conflict can be decided, and a decision is final.** A second decision gets 409 and records nothing. Resolving needs a note, because CareLoop never picks which document is right. A note is optional for dismissing.
- **A decision changes no fact and does not run the rules again.** `detect_conflicts` already leaves decided conflicts alone. To change a value, the clinician corrects the fact, which runs the rules.
- **The audit entry keeps the conflict's rule, fact ids, reasons and note.** An open conflict's reasons are rewritten when its facts are corrected, so the entry records what the clinician actually saw.
- **Locks.** A decision locks the conflict's row before it changes it. `detect_conflicts` now locks the patient FOR NO KEY UPDATE rather than FOR UPDATE. Inserting an audit entry takes FOR KEY SHARE on its patient. With FOR UPDATE, a run that holds the patient and waits to delete the conflict a resolve has locked, while the resolve's audit entry waits for the patient, would deadlock. FOR NO KEY UPDATE still makes two runs for one patient take turns. `detect_conflicts` also locks the stored conflicts it reads (FOR NO KEY UPDATE, with `populate_existing`), so the order is facts, then the patient, then its conflicts. Otherwise a run could read a conflict as open while a decision on it commits, then delete it and lose the decision; with the lock, the run waits for the decision and sees it.
- **`unnormalized_count`** in the list is `normalization.count_waiting_names`, the same rule `waiting_for_names` uses to decide whether to queue normalization.

## Rejected

- **Everything in `conflicts.py`.** It would mix the deterministic rules with HTTP, access checks and audit, in a file already near 400 lines. Fact review keeps the same layers apart.
- **One generic review module for facts and conflicts.** The two actions differ where it matters: a fact decision can change values, derived columns and the conflicts, while a conflict decision changes only its own status. A shared base would be shallow and leak both.
- **Copying the helpers, or moving them into a new shared module.** Copies drift. A new module holding four small names would be shallower than `fact_review.py`, which already owns what a review looks like.
- **Reopening a decided conflict.** The spec keeps a decision made. If a clinician needs to reopen one later, that is a new action with its own audit entry, not an overwrite.
- **Keeping the patient lock FOR UPDATE, and having a decision lock the patient first.** Every decision would then queue behind a reading of the patient, and the lock order would rest on every future caller remembering it.
- **Counting every medication without a generic name, including names over 100 characters.** Those names are never sent to the model. A second rule for "waiting" would let the screen and the queue disagree.

## Consequences

The conflicts screen (`DT4CP8`) and the fact review screen show facts, notes and refusals alike. The model's C5 conflicts (`YT4CP9`) go through the same endpoints with no change. A change to how a fact is shown, or to the note rules, happens once in `fact_review.py` and reaches both screens, so whoever changes it should check both. Any new insert that points at a patient is safe from the deadlock above, as long as no path locks a patient FOR UPDATE.
