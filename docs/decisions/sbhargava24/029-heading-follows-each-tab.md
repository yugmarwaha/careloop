# 029: Every tab that changes what the heading counts loads the heading again

- **Date:** 2026-12-04
- **Status:** Accepted
- **Checkpoint:** None (found reviewing facts by hand on a local stack)

## Context
The patient heading (`PatientHeader`) shows the facts to review, the open conflicts, the Failed documents and the summary's status, and the tab badges repeat the first three. `PatientWorkspace` loads the patient on a tab change, while a document is being read, and when a tab calls `reloadPatient` (`ymarwaha/023`). Only the Documents tab called it. After three approvals the Facts tab's own document picker said "5 waiting for review" while the heading and the Facts badge still said 21; a resolved conflict left "2 open"; and a new summary left the heading at "None yet". The allergy band reloads when the heading's waiting count changes, so an approved allergy kept its AI-suggested mark too.

## Decision
- `FactReviewPage` calls `reloadPatient` in `replace`, which every decision and the undo go through.
- `ConflictsPage` calls it in `replace`, which every decision and reopening go through, and after reloading the list when someone else decided first.
- `SummaryPage` calls it when an attempt is accepted ("Writing…") and when one ends (Ready or Failed).
- Each tab's test counts the heading's `GET /api/patients/5` before and after.

## Rejected
- **Working the new counts out in the browser.** The tab knows its own change, but the counts also depend on the backend's rules (an Unverified fact counts as waiting, an undone decision makes the summary out of date), which would then live in two places.
- **Polling the heading while the workspace is open.** It would catch changes made by others too, but sends a request every few seconds while nothing changes, which `ymarwaha/023` rejected.
- **A shared store of the patient that every tab updates.** It would replace the workspace context for one call per change.

## Consequences
The heading, the badges and the allergy band change with the decision that changed them. Each change costs one more `GET /patients/{id}`, a single query. A new tab that changes a count calls `useReloadPatient()`.
