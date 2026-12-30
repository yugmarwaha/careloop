# pages/portal

The patient portal: what a patient sees of their own record after signing in (decision `raggarwal24/015`, behavior in `docs/specs/patient-portal.md`). Every page sits under `RequireRole roles={['patient']}` in `../../routes.tsx` and calls only `api.portal` in `../../api/client.ts`, whose URLs hold no patient id: the backend takes the patient from the session (`backend/app/portal.py`).

Every word a patient reads is fixed here, the document's own text, or a fact's values, except the overview's sentences, which a clinician approved. The portal gives no advice, no reference ranges and no "high" or "low". An empty list says what the records hold ("No allergies are listed in the records your clinic has."), never "None" (decision `sbhargava24/028`). Text from people and documents is rendered as text, never HTML (decision `raggarwal24/011`), and each page's test feeds it markup. After an action, focus moves to where the work continues and a status region on the page from the start announces it (decision `raggarwal24/010`). Home, My health and Documents follow the selected language. Clinical text stays as written.

| File | What it is |
|---|---|
| `PortalHomePage.tsx` | Home at `/portal` keeps the patient’s name, birth date and MRN above three sections. Health opens with the approved overview, verification counts and allergies. Updates links to the five most recently added originals (New for 14 days), all documents and clinic replies. Care team lists names and roles. |
| `PortalDocumentsPage.tsx` | Documents at `/portal/documents` shows a card per file in the server’s newest-first order. Each links to the original, distinguishes upload dates, identifies the uploader, reports processing or verification and has a separate concern footer. |
| `PortalDocumentIcon.tsx` | Shared document type illustrations for Home updates and Documents. |
| `PortalHistoryPage.tsx` | History, at `/portal/history`: a timeline, one card per document hung from a line, newest first, with who added it and every item read from it as a `PortalItem`; a document still being read, or being checked, says so with its state label. |
| `PortalMessagesPage.tsx` | Messages, at `/portal/messages`: the patient's concerns, newest first, each a card with what it was about and "Waiting for your clinic" or "Answered" in its header, then the patient's message and, indented on green, the answer with who wrote it and when. |
| `MyHealthPage.tsx`, `MyHealthPage.css` | My health, at `/portal/health`: verification counts, **Print**, a verification filter and five category buttons with filtered counts. Medicines opens first. Test histories stay newest first, with verified cards first beneath them. Printing shows all five categories with the current filter, patient identity, date and approved overview. |
| `PortalItem.tsx` | One fact: its name and `itemDetails` in plain words, with its label at the right; a gentle line when the records disagree; the document's own words as a quiet quote; and a foot row with "From: Lab report, 2 Oct 2026, page 2" linking to that page of the original and its `ConcernControl` ("Something looks wrong with metformin"). An Unverified fact shows "See the original document for the amount" and no quote. |
| `ConcernControl.tsx` | **Something looks wrong** names its item or document and opens the review dialog. Cancel and Escape return focus to the trigger. Success focuses the dated confirmation in its place. |
| `DocumentStateLabel.tsx`, `AddedBy.tsx` | The state and uploader labels on History. |
| `VerificationLabel.tsx` | **Verified by clinician** with the reviewer and day (and "Your clinician corrected what the computer read." for a correction), or **Not yet verified** with what that means. Each has its own colour and glyph, through `StatusLabel`'s `human` and `ai` tones. |
| `ConcernForm.tsx`, `ConcernForm.css` | Write and review a message of 1 to 1,000 characters in a native dialog. Show the target on both steps and allow edits. Only **Send message** posts to the clinic. A refusal restores the draft with the error beside it for retry. |
| `ClosingNote.tsx` | The fixed note that ends every portal page, in a quiet panel. |
| `PortalArt.tsx` | Home's illustration, drawn in code: a record card with a heart, a pulse line and a clinician's check, coloured by the `.pa-*` classes. |
| `useLoaded.ts`, `PageState.tsx` | What every portal page does first: load its data once, keep the answer or the error, and show the heading with loading, or the error with **Try again**, until it is there. |
| `words.ts` | The portal's words built from data: `itemDetails`, `amount`, `count`, `documentTitle` ("Lab report, 2 Oct 2026"), `DOCUMENT_STATES` and `openConcernDates`. |
| `portal.css` | The Home switcher, overview illustration, document grid, shared item and verification labels, timeline, messages, disclaimer and print rules. |
| `portal.testing.ts` | For the tests: `portalItem`, a record, a profile and an overview, `portalDocument`, and `fakePortal`, a fake backend for a signed-in patient that records each request. |
| `*.test.tsx` | Each page and component against `fakePortal`. |
