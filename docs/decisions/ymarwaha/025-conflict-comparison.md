# 025: Each conflict is a ConflictComparison, ordered by risk, with the differing fields marked and decided ones collapsed

- **Date:** 2026-12-02
- **Status:** Accepted. Changes Devansh's conflicts screen (`dgupta57/025`): the card layout, the order of the list, and how a decision is shown. The actions, the note handling, focus and announcements stay as `dgupta57/025` and `021` built them.
- **Checkpoint:** UX redesign, steps 2, 4 and 10 (`docs/ux-redesign.md`)

## Context

A missing unit looked as urgent as an allergy conflict. Clinicians had to compare two sentences to find a dose difference, and completed work crowded out open conflicts.

## Decision

Follow `020` in the UI. Rank open C1–C3 as high risk, C5 as an AI contradiction to check and C4 as missing information. Use words and symbols alongside color. Put decided conflicts last, preserving API order within each group.

Compare structured fields side by side before showing the excerpts. Compare shared fields case-insensitively, including medication dose, frequency, route and status, allergy reaction, lab result with unit and diagnosis date. Label absent values and missing units explicitly. Indicate differences visually and to screen readers. Each source identifies its file and page, checks the quote against that page and links to the original.

`ConflictComparison` owns its note and decision forms, including validation errors (`021`). The page handles ordering, announcements, focus and reload after a 409. After a decision, focus the next open conflict in the previous order, falling back to the first open conflict or the item just decided. Collapse decided cards but retain their subject, status, severity, details and Reopen. Show the latest event once, with earlier history available.

## Rejected

- Server-side ranking would impose a display choice on every API caller. Comparing prose, especially generated C5 reasons, would ignore the structured evidence.
- Plain quotes concealed missing matches. Two sets of page controls added clutter. Placing fields first aligned them without requiring CSS subgrid.
- Hiding decisions behind a filter deprived covering clinicians of context. A separate decision line duplicated history.
- Display-only cards pushed form state and error focus into the parent, requiring six callbacks.

## Consequences

Each new rule needs a typed `CONFLICT_RULES` entry. Tests for `DT4CP8` changed to cover severity, source names and links, decision details and history. Shared viewer heading levels and placeholder audit IDs remained limitations.
