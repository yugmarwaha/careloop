# 024: The Facts tab is a list of fact cards beside a sticky source, decided from one bar with keys and Undo

- **Date:** 2026-12-02
- **Status:** Accepted. Changes, in `raggarwal24/004`, "Approve is one click" on every row (it is now one click or key in one bar) and the forms "in the row" (now in the card).
- **Checkpoint:** UX redesign, steps 2, 3, 6, 7, 8, 9 and 13 for the Facts tab (`docs/ux-redesign.md`)

## Context

The Facts table made AI values look as authoritative as reviewed ones. Repeated Approve buttons encouraged clicking down the column. A mistaken decision required another decision.

## Decision

Put the fact list first, beside a sticky, pageable source. Each card identifies its value, quote, file and page. Distinguish AI output from a named person's decision, show the previous value on correction and list failed checks under Unverified. Reserve the warning color for warnings.

A sticky bar acts on the selected fact. Omit repeat decisions and call approval of a corrected fact **Use AI values**. Show low confidence below 0.8 as a prompt to check the quote. This uncalibrated threshold never controls approval.

- A, C and R open or perform the corresponding decision. J and K move focus and selection. Limit shortcuts to the list and bar, ignore forms, modifiers and repeats, and allow disabling them (WCAG 2.1.4).
- Approval requiring acknowledgement (`022`) focuses the reasons. Only **Approve anyway** sends `acknowledge_unverified`.
- Keep Undo available until dismissal or the next decision (WCAG 2.2.1). An assigned clinician can reopen a reviewed fact through `POST /facts/{id}/reopen`. Return it to Unverified if problems remain, otherwise Pending. Clear the correction and review, refresh conflicts and preserve the prior status, note, reviewer, time and correction under `undone` in `fact.reopened`. Reject an already waiting fact with 409.
- Load the patient's audit once and after each change. Group events by fact and offer one retry on failure. Follow `raggarwal24/010` for focus and announcements. Move to the next waiting fact when possible, focus a reopened fact and announce each outcome once.

## Rejected

- Restyling the table left too little room for evidence and forms. Per-row actions encouraged automatic approval. A fixed bottom bar obscured evidence on small screens.
- Global shortcuts could fire during search. Pressing A twice could bypass deliberate confirmation. A timed Undo could disappear before use.
- Restoring an earlier decision could reinstate a judgment the clinician no longer trusted. Sending another decision from the frontend alone would misrepresent the intent in the audit log.
- Always showing confidence suggested false precision. Hiding all scores lost a useful cue. Fetching history per card multiplied requests.

## Consequences

Undo preserves history while returning work to the queue. Calibration and a recorded manual accessibility check were outstanding. [The subsequent redesign](../sbhargava24/023-clinical-command-center.md) changed the card layout and source position.
