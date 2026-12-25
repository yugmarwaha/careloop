# 033: The wide rail lists the assigned patients; the page meets the chrome on a straight, shadowed edge

- **Date:** 2026-12-05
- **Status:** Accepted. Adds to the rail in `032`. Replaces `031`'s rounded page sheet (the 36 px top-left corner, 20 px top corners under 768 px, and the patient banner's matching corners); the rest of `031` stands. The top bar's shadow is gone in `035`, where the rail is the only chrome; `035` adds a search over the patient list.
- **Checkpoint:** None (a frontend design follow-up)

## Context
To move between patients, a nurse or clinician went back to the patient list and found the next name in the table. The wide rail (`032`) had room for words but held a single link. Separately, the page's rounded corner where it met the chrome read as dated next to the rest of the shell, and under 768 px both top corners curved under the rail's row of tiles.

## Decision
- **The assigned patients under Patients, in the wide rail only.** `RAIL_LINKS` marks the staff's Patients link with `patients: true`. When the rail is expanded, that link sits in a row with a chevron button at its right end, and the user's assigned patients are listed under it by name, in name order, each a link to `/patients/:id` (the workspace opens its first tab). The open patient's link has `aria-current="page"` (NavLink matches every tab under it), a stronger wash and semibold words. A long name is cut with an ellipsis and shown whole in the label's `title`. The list scrolls inside the rail when it is long; the Sidebar toggle stays at the bottom.
- **The chevron is a disclosure,** like the Sidebar toggle: one name, "Assigned patients" ("Pacientes asignados"), `aria-expanded` for the state and `aria-controls` on the list, which stays in the page with `hidden` while folded. It sits beside the link, since a button may not sit inside one. It points right when folded and down when shown, turning only without reduced motion. The choice is a new preference, `railPatients` (`careloop.railPatients`, `open` or `closed`, open by default), beside `rail`.
- **One quiet count of open work.** When facts to review, open conflicts or Failed documents wait on a patient, their sum follows the name as a small white count on a faint wash, and the link's name says it in words ("Maria Lopez, 4 waiting"). The counts come from `workCounts`, the one place that says what waits on a patient (`026`). No tone: a count is never patient risk.
- **The names load only while they show.** `RailPatients` (its own file) is mounted only while the rail is expanded and the list open. It asks `GET /api/patients`, the patient list's own call, when it mounts and on each navigation, and does not poll. While it loads, and if the first load fails, nothing shows under Patients; a later failure keeps the names it had.
- **Collapsed rail and narrow screens show no names.** As icons the rail keeps the Patients link alone, with no chevron. Under 768 px, where the rail is a row of tiles, index.css hides the chevron and the list.
- **A straight page edge with a cast shadow.** `<main>` and the patient banner are square. The top bar and the rail each draw a strip just past their edge, a crisp 1 px line (`--chrome-edge`) fading into a soft 12 px shadow (`--chrome-shadow`), so the chrome reads as floating above the page. The bar's strip starts where the rail ends (`--rail-current`, which the grid column reads too) and follows it as the rail widens, so no shadow falls on the rail and bar and rail stay one surface. Both strips sit above the page's sticky bands, so the banner takes the same edge with no rules of its own. In dark mode the line turns a faint light line and the shadow deepens. Under 768 px the bar casts none (it would fall on the rail's row); the row casts it down onto the page. Forced colours draw a plain line under the bar and beside the rail.

## Rejected
- **Initials avatars for patients in the collapsed rail.** Two-letter circles are hard to tell apart (two "ML"s), tips are the only way to read them, and they would crowd the 72 px rail of icons; the wide rail is one click away and remembered.
- **The list in the 768 px row.** A row of names would scroll sideways under the bar and push the page down on a phone; the patient list is one tap away.
- **Sharing the patient list screen's state or poll.** The two live at different levels of the tree; lifting the list into a context would make every screen re-render on each poll for a glance-only list. One load per navigation is enough.
- **Polling the list in the shell.** A second loop would double the patient list screen's traffic while documents are read, for counts that are only a hint.
- **Loading the names on every screen whatever the rail.** It asks the backend for something not shown, and every screen's test would see an extra request.
- **A coloured dot per kind of work.** Three hues in a list of names on the dark chrome is noise, and violet and amber would need their own contrast checks there; one neutral count, with the kinds on the patient's own screen, is calmer.
- **Making the chevron the whole Patients row.** The row is already the link to the patient list; one control per job is clearer.
- **A box-shadow on the top bar.** It would also fall across the top of the rail, a seam in the one chrome surface.
- **An inset shadow on `<main>`.** It scrolls away with the page, so the bar would cast nothing once the page is scrolled.
- **A 1 px light line alone.** On the light page it barely separates the chrome; the shadow carries the "floating" look and the line keeps the edge crisp.
- **Smaller corners.** Any curve still shows the gradient in the corner and needs the banner to copy it; a straight edge needs nothing.

## Consequences
- `--sheet-corners` is gone; `--radius-xl` is the sign-in card's alone. `--rail-current` holds the rail column's width.
- `Preferences` gains `railPatients` and `setRailPatients`; `preferences.test.tsx` covers the default, remembering and an unknown stored value. `Layout.test.tsx` covers the list's links, order, counts in words, `aria-current`, the chevron's toggle and stored choice, no request while folded, no list when collapsed, on a failed load or for an admin, and the Spanish names.
- Another link that should list its items in the wide rail would take the same `patients`-style flag and its own list component.
