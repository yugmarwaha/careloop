# 033: The wide rail lists the assigned patients; the page meets the chrome on a straight, shadowed edge

- **Date:** 2026-12-05
- **Status:** Accepted. Adds to the rail in `032`. Replaces `031`'s rounded page sheet (the 36 px top-left corner, 20 px top corners under 768 px, and the patient banner's matching corners); the rest of `031` stands. The top bar's shadow is gone in `035`, where the rail is the only chrome; `035` adds a search over the patient list.
- **Checkpoint:** None (a frontend design follow-up)

## Context
Staff had to return to the table to switch patients. The expanded rail had space for shortcuts, and the curved page boundary complicated the sticky banner.

## Decision
List assigned patients alphabetically below Patients in the expanded staff rail. Give each chart one link, current across its tabs via `aria-current="page"`. Show full names on hover when truncated. Include the sum of waiting facts, open conflicts and failed documents from `workCounts` (`026`) in the accessible name. Use a neutral count because workload alone conveys no clinical risk.

Beside the Patients link, add an “Assigned patients” disclosure with `aria-controls`, `aria-expanded` and a hidden folded list. Remember `railPatients`, open by default. Respect reduced motion. Scroll long lists independently. Omit the list and toggle when collapsed or below 768 px.

Load assigned names through `GET /api/patients` on opening and navigation while expanded and unfolded. Show nothing during initial loading or failure. Keep previous names after a refresh failure.

Use straight edges and a shadow above sticky elements without crossing the bar–rail junction. On narrow screens cast the shadow below the navigation row only. Adjust contrast in dark mode and use plain lines in forced colours.

## Rejected
- Initials collide and mobile names crowd the page. Making the whole Patients link a toggle would remove direct access to the list.
- Extra polling doubles traffic. Sharing the table's polling state re-renders unrelated screens. Navigation refreshes suffice for approximate counts.
- Rounded corners require matching banner geometry. A bar shadow crosses the rail, an inset page shadow scrolls away and a line alone lacks separation.

## Consequences
Counts may lag between navigations. Test role visibility, folded-state requests, saved preferences, failures, accessible counts and translated controls.
