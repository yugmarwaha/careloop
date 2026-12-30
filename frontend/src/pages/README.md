# pages

One component per screen, each at the route `../routes.tsx` gives it. A screen calls the backend only through `api` in `../api/client.ts`, builds from `../components/`, and shows every failed call with `errorMessage(caught)`. What each screen does is in [`docs/specs/`](../../../docs/specs/README.md).

An action that removes or disables the control pressed (a decision, an upload, a grant) moves focus to where the work continues and announces its result in a `role="status"` element that is on the page from the start; each screen's test checks both (decision `raggarwal24/010`).

Every string from a person, an uploaded file or the model (a note, page text, a quote, a reason, a sentence) is rendered as text, never as HTML. Lint fails on any raw-HTML path, and each screen's test puts markup in its text and checks that it shows as text (decision `raggarwal24/011`). Each output shows its source and how a clinician overrides it, as listed under **Human control** in `docs/specs/ai-safety.md`.

| File | What it is |
|---|---|
| `SignInPage.tsx` | Centered sign-in card with visible labels and a password toggle. A refusal clears, masks and focuses the password. Successful sign-in redirects immediately. |
| `PatientListPage.tsx` | Rounds at `/patients`. Quick picks, name or MRN search, received date, sorting, expandable `PatientBrief` evidence and an Add patient form. Use `?view=all` for the directory or `?view=saved` for in-memory bookmarks. |
| `PatientBrief.tsx` | The expanded worklist row: why the patient needs attention, up to two source quotes, and **Review chart**. It loads only when the row opens. |
| `PatientWorkspace.tsx` | Profile, allergy sources and grouped chart tabs. Invalidates cached evidence on decisions even when work counts do not change. |
| `workspace.ts` | Shared chart route context exposes patient identity, evidence and the refresh action. |
| `worklist.ts` | The worklist's rules, as plain functions over `Patient`: `inLane` (the filter), `laneTotals` (each kind of work's total and how many patients carry it) and `matchesPatient` (name or MRN, ignoring case and accents). Tested through `PatientListPage.test.tsx`. |
| `DocumentsPage.tsx` | Reader pairs a searchable file list with a source preview. The upload steps confirm the file, patient, type and optional date before submitting. Includes processing, retry, portal access and patient concerns. |
| `FactReviewPage.tsx` | Inspector shows the selected fact, source passage, review controls and history. Supports document and fact links, evidence search and keyboard review. |
| `EvidenceSearch.tsx` | The evidence search panel, a region named "Evidence search": a search field with its icon and **Search**, then the passages as a list, each its file and page over a three-line snippet with the question's words marked (as text) and an icon link to the original page. With `onClose` (the Facts tab opens it under its toolbar) it takes focus and closes by button or Escape; without, it stands alone (the empty Facts tab). Keys in it never reach the fact list's shortcuts. |
| `ConflictsPage.tsx` | Review shows dated statements with a docked source. Clinicians can resolve, dismiss or reopen with a required note. Warns when unread documents or unmatched drug names could hide a conflict, and reloads when a document finishes reading. |
| `SummaryPage.tsx` | Sections groups cited statements by verified clinical category. Numbered citations link to original pages. Retains copy, print and regeneration. |
| `PatientOverviewPage.tsx` | Paired patient wording and staff evidence. Approval requires a current, unblocked draft and a clinician. |
| `summarySources.ts` | Number source pages, match verified facts by ID, document and page, and group sentences by clinical category. |
| `PatientConcernsPanel.tsx`, `PatientConcernsPanel.css` | **Patient concerns**, a compact inbox above the Documents card: each open concern (`GET /patients/{id}/concerns?status=open`) as one row, what it is about, when, the patient's words, a link to the fact, and an answer box with **Answer** beside it. An answer removes it, announces it, moves focus to the next concern (or `focusWhenEmpty`) and reloads the heading. With none open it shows only its status region. |
| `PortalVisibility.tsx` | A document's place in the patient's portal, in the Documents reader: `PortalToggle`, the eye icon button that hides it (asking for a staff-only reason in a `ConfirmDialog`) or shows it again, and `PortalHiddenNote`, "Hidden from patient" with who, when and why. |
| `TimelinePage.tsx` | Navigator selects a date to compare verified facts with evidence. Upload dates are labeled separately. |
| `AdminPage.tsx`, `AdminPage.css` | Users at `/admin`. Search the directory, select account details, add a user inline or confirm deactivation. |
| `AdminAccess.tsx`, `AdminAccess.css` | Patient access at `/admin/access`. The matrix loads assignments by visible patient, pages both axes and confirms removals. |
| `AdminAudit.tsx`, `AdminAudit.css` | Audit log at `/admin/audit`. Search and filter loaded admin events, then fetch older entries by cursor. |
| [`portal/`](portal/README.md) | The patient portal's pages, for the patient role: Home at `/portal`, My health, Documents, History and Messages under it, with the item card, its label and the concern form (decision `raggarwal24/015`). |
| `AccountPage.tsx`, `AccountPage.css` | My account at `/account` for every role. The identity card sits beside **Change password** and stacks above it on narrow screens. Each field has a visibility toggle. The form reads autofilled values on submit, checks length and confirmation, and focuses the first invalid field. Success clears and masks the fields, announces the result and focuses the form heading. |
| `NotFoundPage.tsx`, `NotFoundPage.css` | Any unknown route, and a patient the user cannot see (the backend answers both with 404): centred, a code-drawn picture of a missing page under a lens, "Page not found", one sentence that covers both, and a button back to the start page. |
| `*.css` | A screen's own styles, next to it, built from the tokens in `../styles/`. |
| `*.test.tsx` | Each screen against a fake backend: `fetch` is stubbed with the answers the test needs, and every request is recorded so a test can check what was sent. `AdminPage.test.tsx` can replace an answer to show the server's reason; `FactReviewPage.test.tsx` and `SummaryPage.test.tsx` also cover a refused decision, Cancel, and a blocked clipboard. |
| `workspace.testing.ts` | For the tab tests: `answerWorkspace(url)`, called first by every tab test's fake backend, answers the heading's `GET /api/patients/5` with `TEST_PATIENT`, so a tab test never shows Page not found. |
