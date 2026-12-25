# 035: The patient list opens with work tiles that filter it and a card that says where to start

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** None (expo polish, from the canvas the team reviewed on Dec 5)

## Context
The patient list (mock-up 1) already carries every count a user needs: facts to review, open conflicts, failed documents, documents still being read, and the summary's status, with a sentence under the heading that adds them up. What it does not do is help the user act on those totals. To find the patients with open conflicts, a clinician sorts by that column and scans; nothing says which patient to open first, and the sentence's totals cannot be clicked. For the expo, the first screen also has to show at a glance what CareLoop is doing for this user. Any change must use the data `GET /api/patients` already returns, since the final submission is due Dec 8.

## Decision
- **A row of work tiles over the table**: All patients, Facts to review, Possible conflicts, Failed documents and Reading now. Each shows its total in large figures and "in N patients" under it. Each is a toggle button (`aria-pressed`) that filters the table to the patients with that work; pressing it again, or pressing All, shows everyone. A tile no patient is in is disabled, since it would empty the table. The table keeps whatever column order the user chose; the foot adds "Showing only patients with …" while a filter is on.
- **A filter falls back to All when its lane empties.** The list reloads while documents are being read, and a review on another tab can clear a count. A pressed tile that drops to zero would otherwise hide every row behind a filter that is no longer visible as useful. Creating a patient also returns to All, so the new patient's link is in the table to take focus (decision `dgupta57/024`).
- **A Start here card** names one patient, why, and links to the tab where that work is done. The rule is by role, because only a clinician verifies facts and decides conflicts (`require_role` in `fact_review.py` and `conflict_review.py`): a clinician is pointed at open conflicts first, then facts to review, then failed documents; a nurse only at failed documents, which a nurse can retry or upload again. Within a kind, the patient with the highest count wins, and a tie goes to the name first in the alphabet, so the card does not jump between equal patients as the list reloads. No card shows when nothing waits on the role.
- **One module holds the rules.** `pages/worklist.ts` has `laneTotals`, `inLane` and `startHere`, plain functions over `Patient`, unit-tested on their own. The sentence under the heading now takes its totals from `laneTotals` too, so the sentence and the tiles cannot disagree. The card's link takes its tab from `workCounts`, the one place that maps a kind of work to a tab (decision `ymarwaha/026`).
- **Colours keep their meanings.** Each tile's top edge is its work's tone from the table (slate blue for facts, amber for conflicts and failed documents, grey for reading); All takes the accent. Start here sits on the dark chrome, with the chrome's focus ring, so it reads as the app's pointer and apart from panels of data.
- **Every word is in `text.patientList`**, in English and Spanish. The workspace's tabs are still English only, so the Spanish links describe the work ("Ver los posibles conflictos") instead of naming a tab.

## Rejected
- **Sorting the table by urgency by default.** Records `sbhargava24/023` and `dgupta57/024` keep it in name order so a new patient lands where a reload puts it; the card gives the "where to start" answer without moving rows.
- **Pointing a nurse at conflicts or facts.** A nurse can read both but decide neither, so the card would send them to a screen where they can only look.
- **A backend score or a new endpoint for "most urgent".** The list already has every count, and a rule in the frontend is one module and its tests; a server-side score would need a schema field, an API change and migration for no extra information.
- **Tiles that are links to filtered URLs (`/patients?lane=conflicts`).** Useful for sharing a view, but the filter is a glance-and-act control on one screen, and a query parameter adds routing tests and a back-button state for little gain before Dec 8.
- **Replacing the sentence under the heading with the tiles.** The sentence is the one place a screen reader hears all the open work at once, and its tests stay as they are.

## Consequences
- A new kind of work (say, a patient sheet waiting for approval) is one entry in `LANES` and `COUNT`, one place in `ORDER`, and its words in both languages.
- The rule for nurses is narrow on purpose. If nurses gain an action on conflicts (say, confirming an allergy with the patient), `ORDER.nurse` gains `conflicts`.
