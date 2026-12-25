# Accessibility

What the keyboard-only audit of CareLoop found (`RT4CP9`), what was fixed, the same pass on the patient list (`DT4CP7`, `DT4CP9`) and the Possible conflicts tab (`DT4CP8`), and what is still unchecked. The target is WCAG 2.1 AA, as the spec's **Accessibility** acceptance row says.

## How we checked

- **Where:** the deployed app at `http://136.119.111.84`, on 2026-12-01, signed in as each seeded role in turn: clinician, admin and nurse. The data was synthetic patient SYN-00002, with a discharge summary, a prescription and a lab report written for the test and read by the real model (Gemini, before the switch to OpenAI in decision `ymarwaha/039`).
- **Keyboard:** every screen was used with Tab, Shift+Tab and Enter only, from sign-in to a cited summary, recording where focus went after each key and whether a focus ring showed.
- **Automated checks in the page:** for every screen, a script measured the contrast of each piece of text against its real background (4.5:1, or 3:1 for large text), font sizes, that every control has an accessible name, the heading outline, the skip link, live regions, and statuses shown by colour only.
- **Kept by tests:** `frontend/src/styles/tokens.test.ts` holds the colour pairs to WCAG AA, and each screen's test file checks the labels, roles, focus moves and announcements described below.

## What works

These passed on every screen the app has: Sign in, Documents, Facts (with evidence search), Timeline, Summary and Admin.

| Check | Result |
|---|---|
| Keyboard only | Every control is reached with Tab in reading order and used with Enter or Space. No keyboard traps. |
| Focus ring | Every focused control shows a 3 px outline. |
| Skip link | **Skip to main content** is the first Tab stop on every screen and jumps to `<main>`. |
| Contrast | No text below 4.5:1 (3:1 for large text) on any screen, including status labels, muted text and highlighted quotes. |
| Text size | No text under 14 px; body text is 16 px. |
| Labels | Every field has a visible label tied to it, with its hint and error. Every button in a row names its subject: "Approve Diabetes mellitus type 2", "Deactivate Nkem Okafor", "Remove Dr. Priya Nair". |
| Headings | One `<h1>` per screen, and an `<h2>` for each card, in order. |
| Status not by colour alone | Every status is a word (Pending, Approved, Done · 10 facts, Out of date), never a colour only. |
| Errors | A refused action or a failed load shows the server's reason in an alert, which screen readers read at once. |
| Fact review decisions | "Approved: …", "Corrected: …" and "Rejected: …" are announced. The correction form puts focus on its first field. |
| Citations | Each summary citation is a link named for its source, such as "Source 1: discharge_summary_SYN-00002.pdf, page 1". |
| Roles | The nurse's read-only views have no decision buttons and say why; the Tab order skips nothing she can use. The admin sees no clinical content. |
| Page titles | Each screen sets its own browser title, such as "Users and access – CareLoop". |

## What was fixed, and works now

Every failure was of one kind: an action that removes or disables the button just pressed dropped keyboard focus to the top of the page, and its result was not announced. A keyboard user had to Tab from the top again after every approval, and a screen-reader user was not told that an upload, a reading or a summary had finished. The fixes are in merge request !75 (`rishabh/RT4CP9-accessibility`) and follow decision [`raggarwal24/010`](decisions/raggarwal24/010-focus-and-announcements.md). Each has a test that checks where focus lands and what is announced.

| Screen | Was | Now |
|---|---|---|
| Facts | After Approve, Correct or Reject, focus fell to the page top. | Focus moves to the next fact waiting for review, where the selection already moves, or stays on the row when none is left. |
| Facts | Cancel on the correction or reject form lost focus. | Focus returns to the Correct or Reject button that opened the form. |
| Facts | A refused approval or save lost focus. | Focus stays on Approve, or returns to the form's submit button, beside the server's reason. |
| Facts | The source page box took focus, but its name was never read: an `aria-label` on a plain `div` is ignored. | The box is a named region: "Text of discharge_summary_SYN-00002.pdf, page 1". |
| Evidence search | Results arrived silently, and "Searching…" was in a status region added only while searching, which screen readers often skip. | One status region is always on the page and says "Searching…", then "2 passages found for “potassium”." or that none were found. |
| Summary | Generate lost focus, and nothing said when the summary was ready. | Focus waits on the "Writing a new summary" notice, then moves to the new summary's heading, with "The new summary is ready: 7 sentences." announced. A failure puts focus on **Generate again**. |
| Documents | Upload lost focus, and nothing announced the upload or a reading finishing. | Focus returns to **Upload**. "Uploaded lab_report.pdf. It is queued for reading." and "lab_report.pdf is read: 3 facts to review." are announced. A failure is announced by its alert, as before. |
| Admin | Grant access, Remove and Deactivate lost focus and said nothing. | "Nkem Okafor can now open Monte Adrian Medhurst." (or "can no longer", or "is deactivated and signed out") is announced, and focus moves to **Add staff** or **Add user**. |
| Every patient tab | All four tabs had the same browser title, the patient's name, so a screen reader did not say which tab was open after switching. | The title names the tab: "Facts – Monte Adrian Medhurst – CareLoop". |

The deployed app shows these fixes once !75 merges and deploys.

## The patient list (`DT4CP7`, `DT4CP9`)

The patient list was built after the audit, so it had its own pass of decision `010` before its merge request. The pass was run again after `DT4CP9` added the open conflicts and the summary's status to each row.

- **Where:** the whole stack on a laptop (`docker compose up --build`), on 2026-12-01, signed in as the seeded nurse. The list started empty, and the pass created its own synthetic patients through the form. A clinician sees the same screen with the same controls.
- **Keyboard:** Tab, Shift+Tab and Enter only, plus a letter key to choose in the Sex menu. A `focusin` listener recorded where focus went after each key, and whether a focus ring showed.
- **Announcements:** read from the `role="status"` element and the alerts in the page after each action, not by listening with a screen reader.
- **Automated checks in the page:** the same contrast and font-size script as the audit, over every piece of text in `<main>`.
- **Data for the new columns:** the mock model reads no facts, so for the second pass a script in the API container added synthetic facts, conflicts (two open, one dismissed) and summaries (one Failed, one being written) to the local database.
- **Kept by tests:** `frontend/src/pages/PatientListPage.test.tsx` checks each focus move and announcement below, and the words for every count and summary status.

| Check | Result |
|---|---|
| Tab order | Skip link, **CareLoop**, **Log out**, **Create patient**, then each patient's name. Every stop shows the focus ring. |
| Open the form | **Create patient** opens the form with focus on **MRN**. Tab goes through MRN, Full name, Date of birth, Sex, **Create patient** and **Cancel**. |
| Cancel | The form closes, and focus returns to **Create patient**. |
| Blank MRN or name | Nothing is sent. The field is marked invalid, its message ("Enter the MRN.") is tied to it with `aria-describedby`, and focus moves to it. |
| Taken MRN | "The MRN SYN-90001 is already in use." is shown on the MRN field, tied to it the same way, with focus there. |
| Any other refusal | Checked by stopping the API container. The reason is shown in an alert above the buttons, and focus moves to **Create patient**. |
| A patient created | The form closes, the patient joins the list in name order, focus moves to their name, and "Ben Ode is added and assigned to you." is announced. Enter then opens their workspace, titled "Documents – Ben Ode – CareLoop". |
| Labels and structure | Every field has a visible label, with "(required)" on MRN and Full name. The table has a caption and column headers, and each patient's name is the row's header. One `<h1>`, "My patients", and the browser title "My patients – CareLoop". |
| Contrast and text size | The lowest contrast in `<main>` is 5.96:1, and no text is under 14 px. The labels "3 to review", "2 open", "Failed" and "Writing…" are between 6.39:1 and 9.71:1. |
| Status not by colour alone | Every count and status is words in a pill ("3 to review", "2 open", "Out of date", "None yet"), and each sits under a column header (`<th scope="col">`), which ties the words to what they count. The new columns hold no controls, so the Tab order is unchanged. |

### Work tiles and Start here (decision `sbhargava24/035`)

Checked on 2026-12-05 in the Vite dev server against a stand-in API with six synthetic patients, as the seeded clinician and then the seeded nurse, at 1440, 1280 and 375 px, in light and dark, in English and Spanish. The same contrast and font-size script ran over the tiles and the card.

| Check | Result |
|---|---|
| Tab order | After **Create patient**: the five tiles in order (a disabled one is skipped), then **Open Possible conflicts** (or the nurse's **Open Documents**), then the column headers and each patient. |
| Names and state | Each tile is a button named by its words with spaces ("Possible conflicts 6 in 3 patients"), in a group named "Show patients", with `aria-pressed` on the one in force. The card is a region named by its heading, "Start here". |
| Filter | Space or Enter on a tile filters the table, and the foot says "Showing only patients with possible conflicts. 3 patients, sorted by name, A to Z." Pressing it again shows everyone. |
| Focus ring | 3 px accent on the tiles; on the dark card the link takes the chrome's light teal (`--color-focus-on-chrome`). Enter on the link opens that patient's tab. |
| Contrast and text size | Lowest 6.26:1 in light and 6.20:1 in dark (a tile's muted name); nothing under 14 px. |
| Narrow screens | Two tiles a row at 375 px, nothing wider than the screen; five in one row from 1280 px. |

One finding, outside this screen: when nginx cannot reach the API, the alert says "Gateway Time-out", the status text, rather than a sentence in plain words. Every screen shares this behaviour through `request()` in `frontend/src/api/client.ts`.

## The Possible conflicts tab (`DT4CP8`)

The conflicts tab was built after the audit, so it had its own pass of decision `010` before its merge request.

- **Where:** the whole stack on a laptop (`docker compose up --build`), on 2026-12-01, signed in as the seeded nurse and then the seeded clinician. The mock model reads no facts, so a script in the API container added synthetic facts and conflicts to the local database: one C2 (a penicillin allergy and an Amoxil prescription, with their generic names and class) and three C4s. To play a second clinician deciding first, the script dismissed one conflict while the screen still showed it open.
- **Keyboard:** Tab, Shift+Tab and Enter only. A `focusin` listener recorded where focus went after each key, and whether a focus ring showed.
- **Announcements:** read from the `role="status"` element and the alerts in the page after each action, not by listening with a screen reader.
- **Automated checks in the page:** the same contrast and font-size script as the audit, over every piece of text in `<main>`, for both roles.
- **Kept by tests:** `frontend/src/pages/ConflictsPage.test.tsx` checks each focus move and announcement below, including a server failure (500), which was not repeated by hand.

| Check | Result |
|---|---|
| Tab order | From the tabs: each source's "file, page N" link, then **Note**, **Mark resolved** and **Dismiss**, card by card. Every stop shows the focus ring. |
| Structure | Each conflict is a region named by its `<h2>` subject ("penicillin and Amoxil"). One `<h1>`, the patient, and the browser title "Possible conflicts – Ana Ruiz – CareLoop". |
| Labels | The note has a visible label and a hint tied to it. The buttons name their subject after the visible words: "Mark resolved: penicillin and Amoxil", "Dismiss: check 1". Each source link names its file and page. |
| Resolve without a note | The backend's "Write what you decided in the note. CareLoop does not pick which document is right." is shown on the note, tied to it with `aria-describedby`, the note is marked invalid, and focus moves to it. |
| Resolve with a note | The form goes, the card shows "Resolved by Dr. Priya Nair, 1 Dec 2026, 10:43 PM: “…”", "Resolved: penicillin and Amoxil." is announced, and focus moves to the next open conflict's heading. The counts line changes. The audit log holds `conflict.resolved` with the note. |
| Dismiss without a note | Since decision `ymarwaha/021`, refused like resolve: the backend's "Write in the note why this is not a real conflict." is shown on the note, which is marked required and invalid, with focus there. Checked by `ConflictsPage.test.tsx`, not yet by hand. With a note, "Dismissed: check 1." is announced and focus moves to the next open conflict's heading. |
| Reopen (`ymarwaha/021`) | Checked by `ConflictsPage.test.tsx`, not yet by hand. A decided card has **Reopen** ("Reopen: penicillin and Amoxil"). It opens a required **Why reopen** field with a hint, and focus moves there; **Cancel** closes it and returns focus to **Reopen**. A blank note shows the backend's reason on the field, with focus there. A reopening announces "Reopened: penicillin and Amoxil.", moves focus to that conflict's heading, and the card lists the decision it undid. Reopened by someone else first: their 409 message in an alert, the list reloads, and focus moves to the heading. |
| Decided by someone else first | The server's "This conflict is already dismissed." is shown in an alert in the card, the list reloads with the other decision, the form goes, and focus moves to that conflict's heading. |
| Nurse | The same cards with no note or buttons; Tab reaches only the source links. The counts line says only a clinician can resolve or dismiss a conflict. |
| Contrast and text size | The lowest contrast in `<main>` is 5.96:1 for both roles, and no text is under 14 px. The rule and status labels are between 5.98:1 and 9.71:1. Every rule and status is words ("C2 · Allergy and medication", "Open"), not colour alone. |

## The Documents tab's next steps (decision `sbhargava24/036`)

Checked on 2026-12-05 in the Vite dev server against a stand-in API with one synthetic patient and four synthetic documents (Reading, Failed, Done with no facts, Done with 9 facts), as the seeded nurse, at 1440, 1280 and 375 px, in light and dark. The same contrast and font-size script ran over the new card, the row actions and the upload hint. `DocumentsPage.test.tsx` and `DocumentPipeline.test.tsx` keep the focus move, the names and the carried-over type and date.

After the merge with the calm Documents tab (decision `ymarwaha/034`, "Merged with sbhargava24/036") the layout is one full-width card with the form inline, a single status chip per row and the Facts link as an icon button, so the tab order, contrast and narrow-screen results above were measured on the earlier two-column layout and have not been re-measured by hand.

| Check | Result |
|---|---|
| Tab order | In a Failed row: the file name, **Retry**, **Upload a new copy**, then the next row. In a Done row with facts: the file name, then the arrow link to the Facts tab and the open-original link in the last cell. A real Tab onto **Upload a new copy** showed the 3 px focus ring; the other new stops are the same `Button` and link styles. |
| Names | "Retry rx_photo_blurred.jpg", "Upload a new copy of rx_photo_blurred.jpg", and "See the 9 facts from discharge-aisha.pdf on the Facts tab", each naming its document after the visible words. **What reading does** is a region named by its heading, with the steps as a numbered list. |
| Upload a new copy | Focus moves to the file picker, whose hint (tied with `aria-describedby`) now starts "A new copy of rx_photo_blurred.jpg."; Document type reads Prescription and the date 2 Nov 2026, from the failed document. The form is the inline one at the top of the Documents card, and the move scrolls it into view. After the upload the form closes, and the next one opens blank (checked by the test, not by hand). |
| Contrast and text size | Lowest 6.43:1 in light (the old **See the facts** text link) and 7.52:1 in dark (a step's text); nothing under 14 px. The steps' rules are the plain border colour, which carries no meaning. |
| Narrow screens | Nothing wider than the screen at 375 or 1280 px; the steps run five across from 1024 px and one under another below. Retry and **Upload a new copy** wrap one under the other when the Status column is narrow. |

## Not checked yet

- **A real screen reader.** The audit checked what screen readers rely on (names, roles, live regions, focus) with scripts and tests, not by listening with VoiceOver or NVDA. A pass with VoiceOver on the main workflow would confirm the announcements read as intended.
- **Native drop-down menus.** The audit's simulated keys could not open the browser's own `<select>` menus, so those were checked by label and role only. They are the browser's control and work with the keyboard.
- **Zoom and small screens.** Reflow at 400% zoom and phone widths were not tested; CareLoop is built for clinic desktops.
