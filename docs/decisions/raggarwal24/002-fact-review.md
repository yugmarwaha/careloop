# 002: The status holds the decision, and any review can replace another

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** RT4CP4

## Context
A clinician approves, corrects or rejects each extracted fact before it can reach a summary. The `facts` table (`ymarwaha/005`) already has `status`, which every query filters on, and `correction`, which holds the clinician's values beside Gemini's. The review screen also needs who made each decision, when, and why, and the audit log (`001`) needs every decision.

## Decision
- The decision is `facts.status`. A new table, `fact_reviews`, holds one row per reviewed fact: the latest reviewer, the time and the note. A new decision replaces the row; the audit log keeps the earlier ones.
- `approve`, `correct` and `reject` in `backend/app/fact_review.py` are the only code that changes a review. Each saves the status, the review row and an audit entry in one commit. The endpoints lock the fact's row first, so two clinicians reviewing one fact are applied in turn.
- Any decision can replace an earlier one, so a mistake can be fixed. Approving accepts Gemini's values, so approving a corrected fact drops the correction. Repeating the current decision answers 409, so a double click records one action.
- A correction cannot change the fact's kind, must pass `validation.check_values` (the extraction checks that need no quote), and cannot equal the current values.
- When a decision changes the values in use, the columns code derives from them are rebuilt: units are parsed again, and `times_per_day`, `normalized_name` and `drug_class` are cleared when their source field changed, until the frequency parser and normalization exist to call.

## Rejected
- **A `decision` column in `fact_reviews`.** It would repeat `facts.status`, and the two could disagree.
- **Reviewer fields on `facts`.** They would change the shared `Fact` schema (`ymarwaha/004`) for one screen.
- **One row per decision in `fact_reviews`.** The audit log already keeps the history; two histories could disagree.
- **Final decisions.** A clinician who approves the wrong fact would need an admin, and admins never see clinical content.
- **Letting a correction change the kind.** The conflict rules compare facts of one kind; a medication turned into an allergy is a new fact, which the clinician should reject and note instead.
- **Keeping derived values after a correction.** Rule C1 would compare the old frequency, and C2 the old drug class, against the new values.

## Consequences
The summary (RT4CP7) and the timeline read approved and corrected facts by `status`, and use `current_values(fact)`. A correction that changes a name or frequency loses its normalization until normalization (DT4CP4) and the frequency parser (YT4CP6) are called from `_derived()`; the `TODO` there marks the spot.
