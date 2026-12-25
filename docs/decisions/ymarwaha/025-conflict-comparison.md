# 025: Each conflict is a ConflictComparison, ordered by risk, with the differing fields marked and decided ones collapsed

- **Date:** 2026-12-02
- **Status:** Accepted. Changes Devansh's conflicts screen (`dgupta57/025`): the card layout, the order of the list, and how a decision is shown. The actions, the note handling, focus and announcements stay as `dgupta57/025` and `021` built them.
- **Checkpoint:** UX redesign, steps 2, 4 and 10 (`docs/ux-redesign.md`)

## Context

The Possible conflicts tab drew every conflict alike: a rule pill (red for four of five rules), the two facts as a line of text each, and an italic quote. Nothing said which field disagreed, so a clinician had to read "500 mg" against "1000 mg" in two sentences. A missing unit looked as urgent as a penicillin allergy, decided conflicts took as much room as open ones, and the history was a separate "Earlier:" list beside a decision line. The redesign (`docs/ux-redesign.md`, items 2 and 10) asks for a severity bar, aligned sources with the differences marked, the shared `SourceViewer`, `AuditTrailStrip` and `StateMessage`, and Reopen on decided cards.

## Decision

- **`ConflictComparison` in `components/`** draws one conflict and owns its forms (note, Mark resolved, Dismiss, Reopen, and their 422 and other refusals). The page keeps loading, ordering, focus, announcements and the 409 reload, which need the whole list. The tiers, labels, `orderConflicts` and `conflictSubject` live in `conflictSeverity.ts`, so the tier of a rule is decided in one place.
- **Severity tiers from `020`.** C1 to C3: risk, ◆ "High risk · …", red 4 px bar. C5: caution, ▲ "Check · Contradiction the AI found". C4: neutral, ○ "Missing info", without a second phrase that would only repeat it. The rule code follows, muted. An open conflict's status is a plain neutral "Open" with no glyph, so the bar's colour is the only colour that ranks it.
- **Order: open high risk, then open Check, then open Missing info, then decided**, each group in the backend's order. Ordering is on the screen, not in `GET /patients/{id}/conflicts`, because it is a presentation of the same list and the API's "open first, newest first" stays useful to other callers.
- **Focus after a decision goes to the next open conflict below where the decided one was**, read from the order before the change, else the first still open, else the one decided. The decided card then moves to the decided group; focus has already left it.
- **Field tables from the facts already sent.** Medication: Dose, Frequency, Route, Status (Active or Stopped). Allergy: Reaction. Lab result: Result with its unit. Diagnosis: Date, when given. A missing value says "Not stated", and a dose with no unit says "no unit", since a gap is often the conflict. A row is compared only when both sources have it (an allergy against a medication compares nothing), case-insensitively; a row that differs is bold on `--color-caution-bg` with a visually hidden "(differs from the other source)". Values are in tabular figures with the unit muted, so the magnitude reads first.
- **Each source's quote is in a `SourceViewer` without page controls**, capped at 12 rem high and scrolled to the quote, so two fit side by side. Its card title is the provenance ("discharge_lakeview.pdf · page 2") and its link opens the original. The two sources are `.grid-12` / `.col-6`, stacking under 768 px. The field table comes before the page excerpt, so the values line up across the two columns whatever the excerpts' heights.
- **One note for both decisions**, hint "Say what you confirmed, or why this is not a conflict.", still sent as typed so the backend's words explain a blank one (`021`).
- **A decided conflict collapses to one line**: its status (✓ Resolved, human; ⊘ Dismissed, neutral), the subject `<h2>`, the severity in muted words, **Show** (`aria-expanded`, named "Show details: …") and **Reopen**. The Reopen form opens on its own line below. The bar turns green for resolved and grey for dismissed.
- **History is an `AuditTrailStrip` built from `conflict.history`**, newest first, on every card that has any. It replaces both the decision line and the "Earlier:" list: the latest event is the decision, and **Show history** opens the rest.
- **`StateMessage`** for loading ("Loading the conflicts", skeleton after 300 ms), empty ("No possible conflicts" and when the rules run again), and a failed load, now with **Try again**.

## Rejected

- **Keeping the forms in `ConflictsPage.tsx` and making the component display-only.** The component would need six callbacks and the page would still hold each form's state; the 422 and "other failure" handling belong with the field and button they focus.
- **Ordering in the backend.** The tier is a screen meaning from `020`; putting it in the API would make the backend know colours' ranks, and every other caller pays for it.
- **Marking differences by comparing the reasons' text.** The reasons are prose and C5's come from the model; the fields are structured and already on each fact.
- **A plain blockquote instead of `SourceViewer`.** It hides whether the quote is really on its page, which is the check the viewer shows ("not found on this page"), and fact review already teaches clinicians that view.
- **Showing page controls in each source.** Two sets of page buttons per card is too much for a side-by-side check; **Open the original** is there for the rest of the document.
- **Collapsing decided cards to nothing, or hiding them behind a filter.** A covering clinician needs to see what was decided and why (`docs/ux-redesign.md`, Dr. Okoye); one line keeps it in view at little cost.
- **Keeping the decision line beside the strip.** It would say the latest event twice.
- **CSS subgrid to align every row of the two columns.** The field table first gets the comparison aligned; subgrid would tie the layout to a feature the rest of the app does not use.

## Consequences

The tab looks different from Devansh's `DT4CP8` build, and `ConflictsPage.test.tsx` checks the new markup: severity words, the SourceViewer's region and link names, "Show details: …", and the strip's "Resolved by P. Nair" lines. `SourceViewer`'s title is an `<h2>` inside the conflict's `<h2>` region; a heading-level prop on `SourceViewer` (or `Card`) would make it an `<h3>`. `AuditTrailStrip` takes `AuditEvent`, so the card fills `actor_id` and `id` with placeholders the strip does not show; a narrower prop type would remove them. A new rule needs a row in `CONFLICT_RULES`, and TypeScript refuses the build until it has one.
