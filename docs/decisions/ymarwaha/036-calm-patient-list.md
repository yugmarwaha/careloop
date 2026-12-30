# 036: The patient list is a heading, a light Start here card, one row of filter chips with a search, and a three-column table

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the look and layout of `sbhargava24/035` (work tiles, the dark Start here slab) and `sbhargava24/023`'s six columns; its rules, the lanes, Start here by role, falling back to All, and everything in `ymarwaha/023`, `026`, `sbhargava24/028` and `dgupta57/024`, stand.
- **Checkpoint:** None (a frontend design follow-up)

## Context
Large tiles repeated totals, the dark Start here card competed with navigation and most work columns displayed zeros. Staff still needed accurate counts and a clear first action.

## Decision
Show the number of assigned patients and Create patient. Keep the complete count sentence visually hidden so screen readers hear failed and unread documents as well as open work (`sbhargava24/028`). Keep it outside live regions so polling does not repeat it.

Give Start here a separate light card with initials, name, MRN and only work the role can act on, lead action first. Clinicians see conflicts, facts and failed files. Nurses see failed files only (`sbhargava24/035`). The action and labelled counts make another explanation redundant.

Group All, Facts, Conflicts, Failed and Reading as `aria-pressed` filters. Give each its work count, full label and affected patient count. Disable empty lanes. Return to All when the active filter empties or is pressed again. Combine with case- and accent-insensitive name or MRN search. Clear through the button or Escape. Announce no matches once. Creating a patient resets both filters so focus can reach the new link (`dgupta57/024`).

Keep three sortable columns and announce the order, result count and filters.

- **Patient** sorts alphabetically by default for stable placement after reload. Put age, sex and MRN below the name. Stretch the name link across the row, preserving the separately named Failed link to Documents (`ymarwaha/023`).
- **Needs attention** sums facts, open conflicts and failures, breaking ties by conflicts then name. Preserve `workCounts` tones and words (`026`). Show only nonzero pills or a dash named “Nothing waiting”.
- **Summary** puts statuses needing attention first.

Below 640 px stack rows as cards, retaining sort buttons and spelling out counts because touch users cannot rely on hover.

## Rejected
A sort selector hides direction and loses `aria-sort`. Separate MRN and workload columns crowd the table. A scrolling wrapper would clip tips. Keep filters separate from the role-specific recommendation.

## Consequences
MRN and individual work types remain searchable or filterable but lose dedicated sorts. The rail still had its own matcher. Test both languages and roles, fallback and focus after creation. Repeat the manual accessibility check on search, chips and stacked cards.
