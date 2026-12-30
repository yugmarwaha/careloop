# 032: A collapsible rail, icons by default; whole patient rows open the patient; a quieter language pill

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the rail's tiles in `031` (icon over a 14 px label, a white wash and light-teal edge for the current one); the rest of `031` stands. The wide rail's list of assigned patients is added in `033`. The Sidebar toggle moves to the rail's top, icon only, in `035`.
- **Checkpoint:** None (a frontend design follow-up)

## Context
Labels overflowed narrow navigation tiles. Patient rows already opened the chart but lacked a visible affordance. The language picker showed a heavy outline after pointer clicks.

## Decision
Default to a 72 px icon rail and remember the 220 px expanded option through the existing `rail` preference. Keep icons aligned on 44 px targets. Always include full link names, visually hidden when collapsed, with hover and keyboard tips. Mark the current page with `aria-current`, stronger fill, weight and a 3:1 edge against both gradient ends.

Place the “Sidebar” disclosure after navigation so links come first. Use a stable translated name, `aria-controls` and `aria-expanded`. Skip width animation under reduced motion. Below 768 px, show labelled tiles without toggle or tips, regardless of preference.

Underline the patient name on row hover and show the pointer. Stretch the name link across the row, keeping the Failed link above it and sort controls in the header. Keep the native language selector, draw a chevron that passes clicks through, and move keyboard focus indication to the surrounding pill.

## Rejected
- Always expanding costs table width. Unlabelled icons disadvantage new users. Hover expansion shifts content and excludes keyboard and touch users.
- A changing action label can contradict the announced state. A pressed toggle obscures the disclosure relationship.
- Row click handlers duplicate keyboard behaviour and lose native link actions. A custom listbox similarly duplicates native access. Removing the focus ring would leave keyboard users without feedback.

## Consequences
Check fallback for invalid preferences, persistence, translated disclosure names, current-page contrast and independent row links.
