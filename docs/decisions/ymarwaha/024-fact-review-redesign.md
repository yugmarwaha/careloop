# 024: The Facts tab is a list of fact cards beside a sticky source, decided from one bar with keys and Undo

- **Date:** 2026-12-02
- **Status:** Accepted. Changes, in `raggarwal24/004`, "Approve is one click" on every row (it is now one click or key in one bar) and the forms "in the row" (now in the card).
- **Checkpoint:** UX redesign, steps 2, 3, 6, 7, 8, 9 and 13 for the Facts tab (`docs/ux-redesign.md`)

## Context

The Facts tab was a four-column table beside the page text. The value, the quote in italics, "AI confidence 0.97", the status and three buttons sat in every row, so the page read as a grid of equal cells: a Gemini value looked the same as a clinician's, the selected row used the warning colour, and Approve repeated on every row, which invites approving row after row without reading. There was no undo; a wrong click needed a second decision. The source was on the left although the list is the task. The redesign plan (`docs/ux-redesign.md`) names the parts: `FactCard`, `SourceViewer`, `ReviewActionBar`, `AuditTrailStrip`, `StateMessage`, the fact states in the colour table, and the list first.

## Decision

- **Layout.** `.grid-12`: the fact list on 7 columns, first in the DOM and on the left, and `SourceViewer` on 5, sticky. Under 768 px it stacks in DOM order, the list first. `SourcePage` and its CSS are gone; `SourceViewer` gets `pages`, the pages of the shown document's facts, so the reader can step between them.
- **One `FactCard` per fact**, an `<article>` named by its value. Kind as a 14 px muted eyebrow; value at 20 px with the number in tabular figures and the unit muted (`valueParts`, which joins back to exactly `factText`, so announcements and the card's name agree); `StatusLabel` with the new tones: Pending ai ◇ "AI · Pending review", Unverified caution △ "AI · Unverified" with the reasons listed, Approved human ✓ "Approved by P. Nair", Corrected human ✎ with the AI value struck through, Rejected neutral ✕. "Unverified" stays the word, not the plan's "Check failed", because the API, the counts and the docs all call the state that. The quote is an upright serif box under a provenance line (file · page). The left edge is dashed for the model's output and solid for a person's decision. Selected is `--color-selected-row` with an accent edge. The value is the select button (`aria-pressed`), one tab stop per card.
- **Confidence only when low, below `LOW_CONFIDENCE` = 0.8** (`components/factCardParts.ts`). No threshold existed in code (`022` chose none for approving), so 0.8 is a pick, not a measurement. It only adds a line, "Low AI confidence (0.62): the model was unsure. Check the quote." It decides nothing, gates nothing, and the API never sees it.
- **One sticky `ReviewActionBar`** at the top of the list, for the selected fact: Approve (primary; **Use AI values** on a corrected fact), Correct, Reject (a neutral outline: rejecting harms nobody, so no red), Previous, Next, and "Fact 2 of 4". The decision already made is not offered (it would get 409). Correct, Reject and the Unverified confirmation open in the selected card.
- **Keys A, C, R, J, K**, handled by `onKeyDown` on the element around the bar and the list, so they work only while focus is there (WCAG 2.1.4). Never in a field or a form, never with a modifier, never on key repeat. Each button declares its key with `aria-keyshortcuts`. **Keyboard shortcuts** is a disclosure listing them, with a **Use keyboard shortcuts** switch kept in `localStorage` (on by default; if storage throws, they stay on for the visit). J and K move focus with the selection.
- **The Unverified confirm step stays** (`022`). Approve or A on a fact that `needs_acknowledgement` sends nothing and opens the confirmation in its card, with focus on the reasons. The reasons are inside the form, where keys do nothing, so no key can confirm; only **Approve anyway** sends `acknowledge_unverified`.
- **Undo after every decision**, in the bar, until the next decision or **Dismiss**, with no timer (WCAG 2.2.1). It calls the new `POST /facts/{id}/reopen`. `fact_review.reopen` puts an approved, corrected or rejected fact back to waiting: Unverified when `problems` is not empty (the rule the reading used, so an undo never hides a failed check), Pending otherwise. It drops the correction and deletes the review row, since a waiting fact has no review, and brings conflicts up to date like any decision. Its `fact.reopened` audit entry keeps under `undone` the status, note, reviewer, time and correction it took back. Same route pattern and role check as approve: an assigned clinician; a nurse or admin gets 403, anyone else 404; a fact already waiting gets 409. `_ACTIONS` maps both waiting statuses to `fact.reopened`, so `_decide` stays the one save path.
- **History.** `api.patientAudit` loads once when the tab opens and again after each decision or undo, and the page splits it by `target_type == "fact"` and `target_id`. A card with events shows an `AuditTrailStrip`, which carries the latest note; without events it shows the review's note. A failed load is one `StateMessage` error with **Try again** above the list, not one per card.
- **States.** Loading, empty (with **Go to Documents**) and error (with **Try again**, which loads again) are `StateMessage`.
- **Focus and announcements stay as `raggarwal24/010` set them.** A decision moves the selection and focus to the next fact waiting (its select button), or keeps them on that fact; Cancel and a refused one-click approval return focus to the bar's button once it is enabled again; an undo focuses the reopened fact. Each result ("Approved: …", "Undone: … waits for review again.") goes in the tab's status region, which is on the page from the start. The toast has no live role, so nothing is read twice.

## Rejected

- **Keeping the table and restyling it.** A row cannot hold a 20 px value, a quote box, reasons, history and a form without becoming a card anyway, and a table row is a poor name for "the thing under review".
- **Actions on every card.** It is what invited rubber-stamping; one bar for the selected fact asks the clinician to choose a fact first.
- **The bar at the bottom of the screen.** Fixed to the viewport it covers the last card and the source on small screens; sticky at the top of the list it stays near the cards and out of the source's way.
- **Global shortcuts on `document`.** They would fire in the evidence search and on other tabs' content, which fails WCAG 2.1.4 for speech-input users; scoping to the list and the bar, with a switch, satisfies it twice.
- **A key for Approve anyway, or A twice to confirm.** Two quick presses would turn the deliberate step of `022` back into one, which is exactly what it exists to stop.
- **Undo restoring the previous decision** (a correction of an approved fact going back to approved). It would need the decision before last from the audit log and could restore a decision the clinician no longer agrees with. Back to waiting is one rule, and the toast says it.
- **Undo as a frontend-only re-decision** (approve again after a reject). There is no "pending" decision to send, and the audit log would say approved when the clinician meant "never mind".
- **A timed toast that disappears after a few seconds.** It fails WCAG 2.2.1 and is easy to miss; it stays until the next decision.
- **Showing confidence on every fact, or hiding it entirely.** On every fact it is false precision (`docs/ux-redesign.md`, "What looks generic today"); hidden, a clinician loses a cheap hint the model gives. Low only is the plan's middle.
- **Loading history per fact.** One request per card; the patient's log is one request and already newest first.

## Consequences

- A teammate who adds a fact action adds it to `_ACTIONS` and to the bar; one that adds an audit action on facts gets it in the card's history for free.
- `0.8` is a guess, said in the card's words as the model being unsure. If the evaluation ever measures calibration, change `LOW_CONFIDENCE` in one place.
- An undo after a decision that replaced an earlier one goes to waiting, not to the earlier decision; the audit log keeps both.
- The by-hand accessibility pass on this screen (VoiceOver on the bar and the confirmation, keys only inside the list) has not been recorded in `docs/accessibility.md` yet.
