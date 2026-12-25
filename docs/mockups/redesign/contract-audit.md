# CareLoop frontend: redesign contract audit

What every screen and shared component must keep through the redesign: routes, states, actions, accessible names, focus moves, and the strings the tests assert. Read from the frontend on `yug/YT4CP9-YT6CP2-YT8CP3-YT9CP1-c5-vm-readme` (merge request !88) on 2 Dec 2026, so file:line references are to that branch. Paths below are relative to `frontend/src/` unless they start with `backend/`.

The redesign may change markup and CSS freely **only where no test or code queries it**. Everything listed in sections 1 to 3 is load-bearing.

This is the frontend **before** the redesign, kept as the baseline it was checked against. Where the redesign changed a behaviour on purpose (confirm dialogs on Admin, the audit table, Facts' Next and Previous order, conflicts opened by default, "Verified"), the "Screens" part of `docs/decisions/sbhargava24/023-clinical-command-center.md` says what changed and why.

## 0. Global constraints that span screens

- The skip link "Skip to main content" (`href="#main"`) must be the **first link** in the document (`components.test.tsx:151`). `<main id="main" tabIndex={-1}>` must stay (`Layout.tsx:37`).
- The app `<header>` stays the only `banner`. It shows the user's `full_name` as its own text node and the role word (`Nurse`/`Clinician`/`Admin`) as its own element (`auth.test.tsx:148-150`). The user's name must appear only once as an element's own text: tests call `findByText('Priya Nair')`, `'Nkem Okafor'` and `'Ada Admin'` on whole screens (`auth.test.tsx:87,97,138`).
- **Log out** is a `<button>` named "Log out", shown only when signed in (`auth.test.tsx:65,158`). It calls `api.logOut()` and then navigates to `/sign-in` with replace (`Layout.tsx:12-15`).
- `document.title` is always `"<documentTitle or title> – CareLoop"` (en dash), set by `PageHeading` (`PageHeading.tsx:19`).
- **No extra links with these names** anywhere on the workspace: `Patients`, `Documents`, `Facts`, `Timeline`, `Summary`, `Possible conflicts`. Tests use singular `getByRole('link', {name})` (`PatientWorkspace.test.tsx:49,76`; `DocumentsPage.test.tsx:117`; `TimelinePage.test.tsx:66`; `SummaryPage.test.tsx:83`; `ConflictsPage.test.tsx:143`; `FactReviewPage.test.tsx:147`). A global nav link "Patients" in the app header would break `PatientWorkspace.test.tsx:49`.
- **No `<li>` on the Timeline route outside the timeline.** `TimelinePage.test.tsx:62,79` uses `screen.findAllByRole('listitem')` and expects exactly the entries. So the layout header, PatientHeader and TabNav must not use lists.
- **Exactly one `role="status"`** on `/patients` once it has loaded (`PatientListPage.test.tsx:246` `getByRole('status')`). In the patient header, `role="status"` is the Failed-documents line (`PatientHeader.test.tsx:37,45`).
- On the Documents route the documents table must be the **only table with rows** (`DocumentsPage.test.tsx:118` `getAllByRole('row').slice(1)`).
- On `/patients` the six column headers must be the only `columnheader`s on the page (`PatientListPage.test.tsx:91`).
- `StatusLabel`'s class must be **exactly** `status-label status-label--<tone>` with no extra class (`PatientListPage.test.tsx:108-113` compares `className` with `toEqual`). The glyph sits in `span.status-label__glyph[aria-hidden]` **before** the words, and tests read it in `textContent`: "◇4 to review", "✓approved", "△Out of date", "●Queued".
- Glyph per tone (`StatusLabel.tsx:19-26`): ai ◇, human ✓, caution △, risk ◆, info ◐, neutral ○. The legacy tones `ok`, `warn` and `bad` draw no glyph (`StatusLabel.test.tsx:42-45`).
- Every model-, file- or person-sourced string is rendered as text. Tests inject `<b>`, `<img>` and `<script>` and assert that no such element exists. ESLint bans `dangerouslySetInnerHTML`, `innerHTML` and `insertAdjacentHTML`.
- Print CSS (`SummaryPage.css:30-55`) hides `.skip-link`, `.app-header`, `.page-heading__breadcrumb`, `.tab-nav`, `.summary-page .button`, `.summary-page__copied` and `.summary-page__ai-mark`. Keep those class names, or move the rule with them.
- Role guard (`routes.tsx`, `auth/RequireRole.tsx`):
  - `/patients*` is for nurses and clinicians; `/admin` is for admins only.
  - A wrong role is redirected to its home: `/patients` for staff, `/admin` for admins.
  - Signed out goes to `/sign-in` with `state.from`.
  - While the session is checking, the screen shows `<p role="status">Checking your session…</p>`. If the server is unreachable, it shows `Notice tone=error` with the message.
  - Any 401 from any call signs the user out (`api/client.ts:38`).

## 1. Screens

### SignInPage, `/sign-in` (`pages/SignInPage.tsx`)

- **Shows:** `Card` > `PageHeading title="Sign in" subtitle="CareLoop"`, a form with `Field "Email" required` (`type=email`, `autocomplete=username`) and `Field "Password" required` (`type=password`), and a submit Button "Sign in" (primary, class `sign-in__submit`). Under them: "Access is limited to patients assigned to you. All actions are recorded."
- **States:**
  - Sending: the button is disabled.
  - Error: `Notice tone=error` with the server message (`role=alert`), the password is cleared and the email is kept (`auth.test.tsx:118-131`).
  - Signed in: `<Navigate>` to `state.from` (unless it is `/`) or to the role's home.
- **Action:** submit calls `logIn()` (`POST /auth/login {email,password}`).
- **Focus:** browser default.

### PatientListPage, `/patients` (`pages/PatientListPage.tsx`)

- **Shows:**
  - `PageHeading "My patients"`, subtitle "Patients assigned to you." Title: "My patients – CareLoop".
  - A "Create patient" button (class `patient-list__top` wrapper), hidden while the form is open or the list is empty.
  - Hidden `<p role="status">` announcements.
  - `Card flush` > `table.patient-list` with caption "Patients assigned to you" (visually hidden).
  - Columns: `Patient | MRN | Facts to review | Possible conflicts | Failed documents | Summary`.
  - Each row has `th scope=row` with a `Link` to `/patients/{id}` (name = `full_name`) plus `span.patient-list__details` with `ageAndSex` ("58 y · Male").
  - Then the cells: MRN, then 3 `workCounts` cells, then summary `StatusLabel` (`SUMMARY_LABELS`).
- **Count cell:**
  - A zero is `span.patient-list__zero` "0" (no pill).
  - A count above zero is `StatusLabel` in its tone.
  - A Failed count is a `Link` to `/patients/{id}/documents` (class `patient-list__failed`). Its name is "1 failed document for Daniel Reyes" (hidden suffix " document(s) for {name}").
- **Expected row text** (`PatientListPage.test.tsx:95-98`):
  - Daniel: `['SYN-00412','◇4 to review','◆2 open','△1 failed document for Daniel Reyes','△Out of date']`
  - Aisha: `['SYN-00377','0','0','0','✓Up to date']`
- **States:**
  - Loading: `StateMessage loading label="Loading patients" rows=4`.
  - Error: `StateMessage error` with the message and **Try again**, which reloads.
  - Empty: `StateMessage empty title="No patients yet"`, text "No patients are assigned to you yet. Create one, or ask an admin for access.", with the Create patient button as its action. No table.
  - No polling.
- **Roles:** nurse and clinician are identical.
- **Create patient form** (`Card title="Create patient"`, `<form aria-label="Create patient" noValidate>`):
  - Fields: `MRN` (required, maxLength 32), `Full name` (required, 200), `Date of birth` (date, max = today), `Sex` select. Sex options: `['','Not known'],['female','Female'],['male','Male'],['other','Other']`.
  - Buttons: "Create patient" (submit, primary) and "Cancel".
  - Calls `POST /patients {mrn, full_name, date_of_birth|null, sex|null}`.
- **Validation:** a blank MRN gives "Enter the MRN.", a blank name gives "Enter the full name.". The error goes on the field (`aria-invalid`, described-by) and focus moves to that field. A 409 puts the server message on MRN, with focus there. Any other error is `Notice error` above the buttons, with focus on submit.
- **Focus:**
  - Opening the form focuses MRN.
  - Cancel closes the form and focuses "Create patient".
  - Success closes the form, inserts the patient sorted by name, focuses the new patient's link and announces "{name} is added and assigned to you."

### PatientWorkspace, `/patients/:patientId` (`pages/PatientWorkspace.tsx`)

- **Index:** redirects to `documents`. A non-integer or non-positive id shows NotFoundPage.
- **Shows:**
  - `PatientHeader` (see section 2).
  - On a failed first load: `StateMessage error` with **Try again** (it calls `reloadPatient`).
  - `TabNav label="Patient record"` with tabs: Documents, Facts, Possible conflicts, Timeline, Summary (paths `documents|facts|conflicts|timeline|summary`). A tab with a nonzero `workCounts` item gets badge `<StatusLabel tone>{count}<span.visually-hidden> {unit}</span>`.
  - Tab textContent with counts: `['Documents △1 failed','Facts ◇4 to review','Possible conflicts ◆2 open','Timeline','Summary']` (`PatientWorkspace.test.tsx:154`). Accessible names: "Facts 4 to review", "Documents 2 failed".
  - `<Outlet context={{patientId, reloadPatient}}>`.
- **Title:** `"{Tab label} – {name} – CareLoop"`. While loading, the name is "Patient".
- **Loads `GET /patients/{id}`:** on mount, on every pathname change, on `reloadPatient()`, and every **2000 ms** (`POLL_MS` imported from DocumentsPage) while `reading_document_count > 0`.
  - A 404 shows NotFoundPage (no tabs).
  - Another error on the first load: heading "Patient" plus the error. A failed reload keeps the old data.
- **Roles:** staff only. An admin is redirected and the workspace never fetches (`DocumentsPage.test.tsx:262-267`).

### Documents tab, `/patients/:id/documents` (`pages/DocumentsPage.tsx`)

- **Shows:**
  - `div.split`: hidden `<p role="status">`, aside `UploadCard`, then `div.stack`.
  - In the stack: a load error (`Notice error`), one `FailureNotice` per failed document (`Notice error` holding `p.failure-notice__text` with `failure_reason` or "{file} could not be read.", plus a small Retry button named "Retry {filename}"), then `DocumentList`.
- **UploadCard** (`Card title="Upload a document"`, form `noValidate`):
  - `Field "File"` (required, hint "PDF, PNG or JPG, up to 10 MB"), wrapped in `div.drop-zone` (`drop-zone--active` while dragging) with drag-and-drop. Hint text: "or drop a file here", or "Selected: {name} ({size})".
  - `Field "Document type"` select with values unknown / prescription / lab_report / discharge_summary and labels "Detect automatically" / "Prescription" / "Lab report" / "Discharge summary".
  - `Field "Document date (if known)"` date.
  - Button "Upload" (submit, primary), which reads "Uploading…" while sending.
- **Client checks** (no request; the error goes on File with `aria-invalid`):
  - "Choose a PDF, PNG or JPG file to upload."
  - "{name} is empty."
  - "{name} is larger than 10 MB." (`MAX_UPLOAD_BYTES`)
- **Server refusal:** `Notice error` at the top of the form. A 413 becomes "{file} is larger than 10 MB.".
- **Upload:** `POST /patients/{id}/documents` (multipart: `file`, `doc_type`, optional `document_date`). On success:
  - the document is prepended (newest first) and the form resets (type back to `unknown`);
  - the screen announces "Uploaded {file}. It is queued for reading.";
  - `reloadPatient()` runs;
  - focus returns to **Upload** after every send, success or failure (`DocumentsPage.test.tsx:177`).
- **List:**
  - Loading: `StateMessage loading label="Loading documents"`.
  - Empty: `Card` > `StateMessage empty title="No documents yet"`, text "Upload the first one with the form.".
  - Otherwise `Card flush` > `table.documents-table`, caption "The patient's documents, newest first", columns `Document | Type | Date | Uploaded by | Status`.
  - Cells:
    - Document: a link `<a href="/api/documents/{id}/file" target=_blank>` with the filename.
    - Type: `documentTypeName`, or "Detecting…" while unknown and queued or reading.
    - Date: `formatDate`, or "–" (class `nowrap num`).
    - Uploaded by: `uploaded_by_name`.
    - Status: `DocumentPipeline` with `status`, `factCount`, `filename`, `onRetry`, `retrying` and `retryError`.
- **Polling:** `GET /patients/{id}/documents` every **2000 ms** (`export POLL_MS`) while any document is queued or reading; it stops when none is (`DocumentsPage.test.tsx:240-249`). A document moving from queued or reading to done announces "{file} is read: N fact(s) to review."
- **Retry:** `POST /documents/{id}/retry`, from the row's pipeline or the FailureNotice. It replaces the row and calls `reloadPatient()` **exactly once** (`DocumentsPage.test.tsx:145`). An error appears beside the button as `role=alert`.
- **Roles:** nurse and clinician alike.

### Facts tab, `/patients/:id/facts` (`pages/FactReviewPage.tsx`)

- **Loads:** `GET /patients/{id}/facts` (all statuses) and `GET /patients/{id}/audit?limit=200`. The audit is filtered to `target_type==='fact'` and loaded again after each decision and after an undo (`FactReviewPage.test.tsx:235` expects exactly 2 audit GETs after one approve).
- **States:**
  - Error: `StateMessage error` with **Try again**, which loads again.
  - Loading: `StateMessage loading label="Loading the facts" rows=4`.
  - Empty: `StateMessage empty title="No facts yet"`, text "Facts appear here once a document on the Documents tab has been read.", action `Link "Go to Documents"` to `/patients/{id}/documents`. The empty state still renders `EvidenceSearch`.
  - History error: `StateMessage error` "The facts’ history could not be loaded: {msg}" with Try again calling `loadHistory`.
- **Layout:**
  - Hidden `<p role="status">`.
  - When there are more than one document: `Field "Document"` select, options "{filename} ({n} waiting for review)".
  - `div.grid-12.fact-review` containing:
    - `div.col-7.fact-review__work`, which holds the onKeyDown handler and contains:
      - `<section class="card card--raised" aria-labelledby>`, with `<h2>` "Extracted facts ({n})" (a region with that name) and the line "{waiting} waiting for review";
      - `ReviewActionBar` (clinician only);
      - `<ol.fact-review__list.plain-list>` of `FactCard`s, with the form as children;
      - the note "Only approved or corrected facts are used in the summary." plus, for non-clinicians, " Only a clinician can approve, correct or reject a fact.";
      - `EvidenceSearch`.
    - `div.col-5.fact-review__source` with `SourceViewer fact=selected quotes=shown pages=[distinct pages of shown]`.
- **Selection:** the first waiting fact (pending or unverified), else the first fact. Changing document selects that document's first waiting fact.
- **Actions** (clinician; from `ReviewActionBar`, from keys, or inside the card):
  - **Approve:** `POST /facts/{id}/approve {note:null, acknowledge_unverified:false}`.
    - If the fact `needs_acknowledgement`, the screen instead opens `ConfirmApproval` in the card, form named "Confirm approving {factText}", and announces "{name} is Unverified. Confirm …". The form shows:
      - the reasons box `div.fact-review__confirm[tabIndex=-1]` with "This fact is Unverified." and the problems, which takes focus on open;
      - the link "Open the original, page N";
      - `Note`;
      - **Approve anyway** (it calls approve with `acknowledge_unverified:true`) and **Cancel**.
  - **Correct:** opens `CorrectionForm`, form named "Correct {factText}", with focus on Name. Fields:
    - Name (required);
    - per kind: Dose, Dose unit, Frequency, Route (medication); Reaction (allergy); Value, Unit, "Result in words, when there is no number" (lab_result);
    - "Taking it now?" (medication) with options Not stated / Yes / "No, stopped";
    - Date;
    - Note.
    - Buttons: **Save correction** and Cancel. It calls `POST /facts/{id}/correct {values (whole FactValues), note}`.
  - **Reject:** opens `RejectForm`, form named "Reject {factText}", with Note autofocused. Buttons: **Reject fact** and Cancel. It calls `POST /facts/{id}/reject {note}`.
  - **Undo:** the toast in the bar calls `POST /facts/{id}/reopen {note:null}` and announces "Undone: {name} waits for review again.". An error appears as `role=alert` in the toast, and the Undo button stays enabled.
  - **Next and Previous** move through the shown facts.
- **Announcements:** "Approved: {name}." / "Corrected: …" / "Rejected: …". The toast message repeats the same text. The Undo button's name is "Undo approving|correcting|rejecting {name}".
- **Focus:**
  - After a decision, selection and focus move to the next waiting fact's select button, or stay on this card when none is left.
  - Cancel returns focus to the bar button that opened the form; Cancel on the confirmation returns to Approve.
  - A refused one-click approve shows a `role=alert` in the bar and focus returns to Approve.
  - A refused form submit shows `Notice error` and focus returns to the form's submit button.
  - After an undo, focus goes to the reopened card.
- **Keyboard:**
  - A, C, R, J and K (any case) act while focus is inside `.fact-review__work`, but never in input, textarea, select, form or `[contenteditable]`, and never with a modifier or a held key (`reviewShortcuts.ts:23-29`).
  - J and K by key also move focus to the newly selected card.
  - A switch stored in `localStorage['careloop.reviewShortcuts']` (`on`/`off`) turns them off.
  - The SourceViewer uses `[` and `]` for pages.
- **Nurse:** no `ReviewActionBar`, no forms, no buttons named `/^(Approve|Correct|Reject) /`, no group `/^Review /` (`FactReviewPage.test.tsx:595-597`).
- **Singular queries on this page:** `findByRole('alert')`, `getByRole('button',{name:'Cancel'})` (only one form open at a time), `getByRole('searchbox')`, `getByLabelText('Note')`.

### EvidenceSearch (part of the Facts tab, `pages/EvidenceSearch.tsx`, props `{patientId: number}`)

- `Card title="Evidence search"`, a region with that name.
- `<form role="search">` with `Field "Search this patient's documents"` (hint "For example: potassium, or stopped lisinopril.", `type=search`, maxLength 500) and the Button "Search", disabled while the trimmed query is empty or a search is sending.
- Calls `POST /patients/{id}/search {query: trimmed}`.
- A status `<p role="status">` is always present. It reads "Searching…", "N passage(s) found for “q”." or "No passages found for “q”.". It has class `muted`, or `visually-hidden` when the search found nothing.
- Empty: `StateMessage empty title="No passages match"`.
- Error: `Notice error`.
- Results: `<ol aria-label="Passages found">` with one `li` per passage: `<h3>` "{filename} · page N", `p.evidence-search__text` (the passage), and the link "Open page N" (named "Open {filename}, page N", href `documentPageUrl`).
- Available to nurses too.

### Possible conflicts tab, `/patients/:id/conflicts` (`pages/ConflictsPage.tsx`)

- **Loads:** `GET /patients/{id}/conflicts` returns `{conflicts, unnormalized_count}`.
- **States:**
  - Error: `StateMessage error` with **Try again** (it clears the view and loads again).
  - Loading: `StateMessage loading label="Loading the conflicts" rows=3`.
  - Empty: `StateMessage empty title="No possible conflicts"`, text "The rules run again after each document is read and each correction or rejection of a fact."
- **Shows:**
  - Hidden `<p role="status">`.
  - The muted line "CareLoop shows where documents disagree. It does not decide which is correct."
  - When `unnormalized_count > 0`: `Notice warn` "N drug names are not normalized yet, so a conflict between two names for one drug may be missing."
  - `div.conflicts__list` of `ConflictComparison`s in `orderConflicts` order (open risk, open caution, open neutral, then decided).
  - The counts line `p.conflicts__counts` "Open: N · Resolved: N · Dismissed: N. Every decision is saved with the clinician’s name and the time." plus, for non-clinicians, " Only a clinician can resolve, dismiss or reopen a conflict."
- **Actions:** inside `ConflictComparison` (section 2).
- **Announcements:** "Resolved|Dismissed|Reopened: {subject}."
- **Focus:**
  - After a decision, to the `<h2>` of the next open conflict below, else the first open one, else this one.
  - After a reopen, to its own `<h2>`.
  - On a 409, the screen stores the message per conflict, reloads the list and focuses that conflict's `<h2>`.
- **Nurse:** no Note, no Mark resolved, Dismiss or Reopen; Show and Hide still work.

### Timeline tab, `/patients/:id/timeline` (`pages/TimelinePage.tsx`)

- **Loads:** `GET /patients/{id}/timeline`.
- **States:**
  - Error: `Notice error` (no retry).
  - Loading: `StateMessage loading label="Loading the timeline"`.
  - Empty: inside the Card, `StateMessage empty title="Nothing on the timeline yet"`, text "Facts appear here once a clinician approves or corrects them."
- **Shows:** `Card` > `<ol.timeline>` with one `li.timeline__entry` per document, then the note "Shows approved and corrected facts by date. Facts waiting for review are counted, not shown."
- **Entry:**
  - `p.timeline__heading`: `<time datetime={YYYY-MM-DD}><strong>{formatDate}</strong></time>`, then " (uploaded; the document has no date)" when dated by upload, then " · {Doc type}" and " · {filename}". When facts wait, `StatusLabel caution` "N fact(s) waiting for review".
  - Then one `p.timeline__facts` per kind (`KIND_ORDER`): "{Kind(s)}: " followed by facts joined by " · ". Each fact is `factText`, then `StatusLabel human` "approved", or `glyph="✎"` "corrected".
- **Expected text:** "Diagnoses: type 2 diabetes ✓approved · hypertension ✓approved" (`TimelinePage.test.tsx:70`).
- **Read-only** for all staff. No polling.

### Summary tab, `/patients/:id/summary` (`pages/SummaryPage.tsx`)

- **Loads:** `GET /patients/{id}/summary` returns `{current, attempt}`. While `attempt.status==='generating'`, it loads again every **2000 ms** (`export POLL_MS`) and stops after.
- **States:**
  - Error with no view: `Notice error`.
  - Loading: `StateMessage loading label="Loading the summary"`.
  - A later error with a view: `Notice error` above.
  - Refused generate: `Notice error`.
  - Writing: `div.summary-page__writing[tabIndex=-1]` > `Notice` "Writing a new summary from the approved and corrected facts. This takes up to a minute." It takes focus.
  - Failed attempt: `div.summary-page__failed` > `Notice error` with the failure_reason, "Asked for by {name} on {dateTime}." and the button "Generate again". The failed attempt shows **beside** the current summary, never in its place.
  - Out of date (when not generating): `Notice warn` "This summary is out of date. {reasons joined by space}" with the button "Generate new summary".
  - No summary: `Card` > `StateMessage empty title="No summary yet"`. A clinician sees "A summary is written from the approved and corrected facts only, and each sentence links to its source." with the action "Generate summary". Others see "A clinician can generate one once facts are approved." and no button.
- **SummaryCard** (`div.split.summary-page__summary`):
  - Main column: `Card title="Patient record summary"` holding:
    - `p.summary-page__ai-mark` "Written by Gemini, citing N clinician-approved fact(s)";
    - `p.summary-page__meta` "Generated {dateTime} by {name}, from approved and corrected facts";
    - buttons "Copy to clinic note" (primary), "Print" (`window.print()`) and, when current and not out of date and not failed, "Generate new summary";
    - `p.summary-page__copied[role=status]`;
    - each sentence as `p.summary-page__sentence` followed by one `CitationChip` per distinct source number;
    - the footer "Rejected and pending facts are not included. N sentence(s) was/were removed by the citation check."
  - Aside: `Card title="Sources"` > `ol.plain-list`, items "[N] {file}, p. {page} · view". The "view" link is named "View {file}, page N".
- **Generate:** `POST /patients/{id}/summaries`. The button is primary when there is no current summary, else secondary. It is disabled while asking or generating.
- **Copy:** `navigator.clipboard.writeText` of the plain text (header line, sentences with "[n]", "Sources:" lines). Success: "Copied to the clipboard, with its sources." Failure: "The browser blocked copying. Select the summary and copy it instead."
- **Focus and announcements:**
  - Generating moves focus to the writing notice.
  - On success, focus goes to `.summary-page__summary h2` (the code adds tabindex -1) and the screen announces "The new summary is ready: N sentence(s)."
  - On failure, focus goes to `.summary-page__failed button`.
  - The code queries these selectors directly (`SummaryPage.tsx:79,83`).
- **Roles:** only a clinician sees Generate buttons (`canGenerate`).

### AdminPage, `/admin` (`pages/AdminPage.tsx`)

- **Shows:** `PageHeading "Users and access"`, subtitle "Admins manage accounts and patient assignments. Admins cannot open clinical documents." Below it, `div.split`: on the left the Users card; on the aside, the Patient access card and the Recent audit events card.
- **Users** (`Card title="Users" flush`, a region named "Users"):
  - While loading: `StateMessage loading "Loading users"`.
  - The table has columns Name, Email, Role (`ROLE_NAMES`), Status and Actions (visually hidden). Status is `StatusLabel human` "Active", or `neutral glyph="⊘"` "Deactivated".
  - **Deactivate:** a small Button named "Deactivate {name}", shown only for active users other than me. It runs `window.confirm("Deactivate {name}? They are signed out at once and can no longer sign in.")`, then `POST /admin/users/{id}/deactivate`, announces "{name} is deactivated and signed out." and focuses **Add user**.
  - **Add user:** the button (outside the card) opens `Card title="Add a user"` > `form aria-label="Add a user"` with fields Full name, Email, Role (nurse/clinician/admin, labels Nurse/Clinician/Admin) and "Initial password" (hint "At least 12 characters. Give it to the user; only its hash is stored."), all required. Buttons: "Add user" (submit) and Cancel. It calls `POST /admin/users`.
  - Errors: `Notice error`.
- **Patient access** (`Card title="Patient access"`):
  - `Field "Patient"` select, first option "Choose a patient", then options "{name} · {mrn}" (from `GET /admin/patients`).
  - Choosing a patient calls `GET /admin/patients/{id}/assignments`.
  - While loading: `StateMessage loading "Loading staff"`.
  - Empty: `StateMessage empty "No staff have access to this patient yet"`, text "Grant access with the form below."
  - Otherwise a table with columns Staff ("{name} ({role})" cell), Since (`formatDate`) and Actions (the button "Remove", named "Remove {name}", which calls `DELETE …/assignments/{userId}`).
  - `Field "Add staff"` select, first option "Choose a user", offering active non-admin users who are not yet assigned, labelled "{name} ({role})". Then the primary button "Grant access", disabled while nothing is chosen. It calls `POST …/assignments {user_id}`.
  - Announcements: "{name} can now open {patient}." and "{name} can no longer open {patient}.". After either, focus goes to the **Add staff** select.
- **Recent audit events** (`Card title="Recent audit events"`):
  - `GET /audit?limit=10`, loaded again after every admin change.
  - Loading: "Loading events". Empty: "Nothing has been recorded yet".
  - Otherwise `ul.plain-list` with items "{time} · {actor} {action words} ({patient})". The action words are in `ACTION_WORDS` (`AdminPage.tsx:380-393`).

### NotFoundPage, any unknown path, and a 404 patient (`pages/NotFoundPage.tsx`)

- `PageHeading "Page not found"` and the link "Go to the start page" to `/`.

## 2. Shared components (props and what is queried)

| Component | Props | Roles, names and classes others rely on |
|---|---|---|
| `Button` | `ButtonHTMLAttributes` & `variant?: 'primary'\|'secondary'` (default secondary), `size?: 'normal'\|'small'`, `type` (default `button`), `ref` | class `button button--{variant} [button--small] [className]` (`components.test.tsx:31`). Native `<button>`. |
| `Card` | `title?: string`, `flush?: boolean`, `children` | `<section class="card[ card--flush]" aria-labelledby>` + `<h2>` when titled, so it is a **region named by the title**. Tests query the regions "Users", "Patient access", "Recent audit events", "Evidence search", "Patient record summary", "Sources", "{file} · page N". |
| `Field` | `label: string`, `hint?`, `error?`, `required?`, `children: (control: FieldControlProps) => ReactNode` | `<label for>` holds the label text plus `<span class="muted"> (required)</span>`. The hint `p.field__hint#id-hint` and the error `p.field__error#id-error` are both in `aria-describedby` (hint first). It sets `aria-invalid` and `required`. Tests match labels by exact string ("Note", "Dose", "Document type", "Add staff", "Patient", "Document") and by regex (/MRN/, /Full name/, /^File/, /Note/, /Why reopen/). |
| `Notice` | `tone?: 'info'\|'warn'\|'error'`, `live?: boolean`, `children` | `div.notice.notice--{tone}`. An error is `role=alert` and the others `role=status`; `live=false` drops the role. `closest('.notice')` is used in `SummaryPage.test.tsx:208`. |
| `PageHeading` | `title: string`, `subtitle?: ReactNode`, `breadcrumb?: ReactNode`, `documentTitle?: string` | The one `<h1>`. `nav[aria-label="Breadcrumb"].page-heading__breadcrumb`. Sets `document.title`. |
| `TabNav` | `label: string`, `tabs: Tab[]` (`{to, label, badge?: ReactNode}`) | `nav[aria-label]` with `NavLink end`, class `tab-nav__tab`. The current tab has `aria-current="page"`. The link name is label + badge text. **No list markup** (Timeline constraint). |
| `StatusLabel` | `tone?: Tone` (`ai\|human\|caution\|risk\|info\|neutral\|ok\|warn\|bad`), `glyph?: string`, `children` | Exactly `span.status-label.status-label--{tone}` > `span.status-label__glyph[aria-hidden]` + the words. `glyph=""` suppresses the glyph (Conflicts "Open"). |
| `StateMessage` | `{variant:'loading', label, rows?}` \| `{variant:'empty', title, children?, action?}` \| `{variant:'error', children, onRetry}` | Loading is `div.state-message[role=status][aria-busy=true]` with a hidden label, plus `.state-message__skeleton[aria-hidden]` after `SKELETON_DELAY_MS=300`. Empty is `p.state-message__title`, `p.state-message__text` and `div.state-message__action`, with no role. Error is `Notice error` > `p.state-message__text` + Button "Try again". |
| `PatientHeader` | `patientId: number`, `patient: Patient\|null`, `openTab?: string`, `documentTitle: string` | `header.patient-header`. `PageHeading` title is the name, or "Patient" while null. The breadcrumb is the link "Patients" plus " / {name}". The subtitle is `span.patient-header__identity` = `span.patient-header__mrn`(`span.patient-header__mrn-label` "MRN" + " SYN-00412") + " · {age y · Sex} · Born {date}". `getByText('SYN-00412').parentElement` must read exactly "MRN SYN-00412" when the rest is unknown. The work strip is `dl.patient-header__work` > `div.patient-header__item` > `dt` + `dd` (dd must be the dt's **next sibling**). Items are only the nonzero counts ("Facts to review", "Possible conflicts", "Failed documents"), else `dt "To do"` / `dd.patient-header__calm "Nothing waiting"`, then always `dt "Summary"`. Each dd is a `Link.patient-header__link` around the `StatusLabel`, except on the open tab. Always-present `p.visually-hidden[role=status]`: "N document(s) could not be read. The reasons and Retry are on the Documents tab." or empty. |
| `patientWork` (`workCounts`, `SUMMARY_LABELS`) | `workCounts(patient) → WorkCount{kind,tab,term,count,unit,words,tone}` | words "4 to review"/"2 open"/"1 failed" with tones ai/risk/caution; zero is words "0" with tone null. Summary: ready "Up to date" human; out_of_date "Out of date" caution; generating "Writing…" info; failed "Failed" caution; none "None yet" neutral. |
| `DocumentPipeline` | `status`, `factCount?`, `failureReason?`, `filename?`, `onRetry?`, `retrying?`, `retryError?` | `div.pipeline` > `ol.pipeline__steps` > 3× `li.pipeline__step.pipeline__step--{name}.pipeline__step--{complete\|current\|upcoming}` (the current one has `aria-current="step"`) with `span.pipeline__glyph[aria-hidden]`. Texts: "Queued", "Reading", then "Done"/"Done · N fact(s)"/"Failed". Glyphs: ○ ◐ ● △ (`DocumentPipeline.test.tsx:13,154`). When failed: `p.pipeline__reason`, the Button "Retry"/"Retrying…" named "Retry {filename}", and `p.pipeline__error[role=alert]`. **No** status or aria-live. |
| `FactCard` | `fact: ReviewFact`, `selected: boolean`, `onSelect`, `focusRequest?: number`, `history?: AuditEvent[]`, `children?` | `<article aria-labelledby>`, named by `factText(current)`. Classes: `fact-card fact-card--{status} fact-card--{ai\|human\|neutral} [is-selected]`. Pieces: `p.fact-card__kind` (the kind); `StatusLabel` with words "AI · Pending review" ◇, "AI · Unverified" △, "Approved by P. Nair" ✓, "Corrected by …" ✎, "Rejected by …" ✕; `<h3>` > `button.fact-card__select[aria-pressed]` (the value, number in `span.num.fact-card__amount`, unit `span.fact-card__unit`); `p.fact-card__was` "The AI read: <s>…</s>"; `ul[aria-label="Why it is Unverified"]`; `p.fact-card__confidence` "Low AI confidence (0.62): …" only below 0.8; `figure` > `figcaption` "{file} · p. N" + `<blockquote>` quote; `AuditTrailStrip`, or `p.fact-card__note` "Note: “…”". |
| `ReviewActionBar` | `name`, `status: FactStatus`, `position`, `total`, `busy`, `onAction(ReviewAction)`, `shortcuts`, `onShortcutsChange`, `focus?`, `refused?`, `undo?: ReviewUndo{message,label,busy,error,onUndo,onDismiss}` | `div.review-bar[role=group][aria-label="Review {name}"]`, with "Fact N of M". Approve is primary, named "Approve {name}" ("Use AI values for {name}" when corrected), hidden when approved. Correct is named "Correct {name}". Reject is named "Reject {name}" and hidden when rejected. "Previous"/"Next" are disabled at the ends. Each has `aria-keyshortcuts` A/C/R/K/J while shortcuts are on. The toggle "Keyboard shortcuts" (`aria-expanded`, `aria-controls`) opens a `hidden` panel with a `<dl>` of `REVIEW_SHORTCUTS` words and the checkbox "Use keyboard shortcuts". A refusal is `p.review-bar__refused[role=alert]`. The toast shows the message, a Button "Undo" (named by `undo.label`), the button named "Dismiss this message" and an error as `role=alert`. Focus requests apply once the button is enabled again. |
| `SourceViewer` | `fact: ReviewFact`, `quotes: ReviewFact[]`, `pageCount?: number`, `pages?: number[]` | `Card title="{file} · page N"` (a region). It calls `GET /documents/{id}/pages/{page}`. While loading: "Loading the page…". An error shows the server text. Transcription shows "The AI transcribed this text from an image. Open the original to compare." A missing quote shows `p.source-viewer__missing` "This fact’s quote was not found on this page." The Button "Jump to quote" is disabled or absent when there is nothing to jump to. `div.source-viewer__page[tabIndex=0][role=region][aria-label="Text of {file}, page N"]` holds `mark.evidence.evidence--selected[aria-current=true][tabIndex=-1]` and `mark.evidence.evidence--quote`. The link "Open the original, page N" goes to `documentPageUrl`. With pages: "Previous page", a `select` labelled "Page" (combobox), and "Next page". Keys `[`/`]` act inside `.source-viewer`. A `role=status` says "Showing page N[ of T]." and "Back on page N[ of T], at the fact’s quote.". `scrollIntoBox` finds `.source-viewer__page`. |
| `ConflictComparison` | `conflict: Conflict`, `canDecide: boolean`, `refusal: string\|null`, `headingRef(h)`, `onDecided(changed, 'Resolved'\|'Dismissed')`, `onReopened(changed)`, `onDecidedElsewhere(message)` | `<section class="card conflict-card conflict-card--{tier\|human\|neutral} (card--raised \| conflict-card--decided)" aria-labelledby>`, a region named by the subject. **Open:** severity `StatusLabel` with tier tone and glyph (◆ risk, ▲ caution, ○ neutral) and labels "High risk · Dose, frequency or route differs", "High risk · Allergy and medication", "High risk · Stopped drug listed as active", "Missing info", "Check · Contradiction the AI found"; the rule code `span.conflict-card__rule` ("C2"); `StatusLabel neutral glyph=""` "Open"; `h2.conflict-card__subject[tabIndex=-1]`. **Decided:** a line with `StatusLabel` "Resolved" (human ✓) or "Dismissed" (neutral ⊘), the h2, "{rule label} · Cn", the Button "Show"/"Hide" named "Show details: {subject}"/"Hide details: …" (`aria-expanded`, `aria-controls`), and the button named "Reopen: {subject}". The details `div[hidden]` hold: one side per fact (`div.col-6.conflict-side`) with "{Kind}: {factText}[ (corrected by a clinician)]"; `table.conflict-fields` (hidden caption "Fields in {file}, page N") with rows th Dose/Frequency/Route/Status, Reaction, Result or Date, the differing td `.conflict-fields__differs` plus the hidden " (differs from the other source)", the unit `span.conflict-fields__unit` and "Not stated"; "Compared by generic name X, class Y."; and `SourceViewer` without pages. Then `ul.conflict-card__reasons`. History: `AuditTrailStrip`. **Decision form:** `Field "Note"` required (hint "Say what you confirmed, or why this is not a conflict."), Buttons "Mark resolved" (named "Mark resolved: {subject}") and "Dismiss" (named "Dismiss: {subject}"). **Reopen form:** `Field "Why reopen"` required (hint "Say what changed, such as a new document or a call with the prescriber."), Buttons "Reopen conflict" (named "Reopen conflict: {subject}") and "Cancel". Errors: 422 goes on the note field with focus there; 409 calls `onDecidedElsewhere`; others give `Notice error` with focus on the pressed button. A decided card's only buttons are `['Show details: X','Reopen: X']` (`ConflictsPage.test.tsx:231`). |
| `AuditTrailStrip` | `events: AuditEvent[]`, `loading?`, `error?`, `onRetry?` | `ol[aria-label="History"].audit-trail__list` > `li` "{Verb} by P. Nair, {dateTime}" + `span.audit-trail__note` "With note: …". Collapsed to 1. The toggle `button.audit-trail__toggle` reads "Show history (N earlier)" or "Hide history" (`aria-expanded`, `aria-controls`). Loading: `p[role=status]` "Loading history…". Empty: "No history yet." Error: `Notice` + "Try again". |
| `CitationChip` | `number`, `filename`, `page`, `href`, `facts: CitedFact[]` (`{id, text?, quote?, reviewer?}`) | `span.citation-chip` > `sup.citation-chip__print[aria-hidden]` "[n]" + `button.citation-chip__button.num` with text "n · p.P", named "Source n: {file}, page P" (`aria-expanded`, `aria-controls`). The popover is `span.citation-chip__popover[role=group][aria-label="Source n"][hidden]`, with "{file} · p. P", the facts, or "This cites N clinician-approved fact(s) from this page. Its/Their quote(s) are on the Facts tab.", and the link "Open original" named "Open original: {file}, page P" (`target=_blank`). Escape closes it and focuses the chip; a pointerdown outside closes it. |
| `Layout` | none | `a.skip-link` (first link), `header.app-header` > `Link.app-header__brand` "CareLoop" to `/` + `div.app-header__user` (name, "·", `<strong>`role, Button "Log out"), `<main id="main" tabIndex=-1>`. |

Helpers the screens rely on (`components/index.ts`): `orderConflicts`, `conflictSubject` (names joined by " and "), `factStatusLabel`, `LOW_CONFIDENCE`, `valueParts`, `REVIEW_SHORTCUTS`, `reviewShortcut`, `useShortcutSetting`, `SUMMARY_LABELS`, `workCounts`.

## 3. Strings and names tests assert, by test file

Changing any of these means editing the named test. "name" is an accessible name; "text" is visible text.

**`auth/auth.test.tsx`**
- Labels: /Email/, /Password/.
- Buttons: "Sign in", "Log out".
- Headings: "Sign in", "Users and access".
- Alerts: "Email or password is incorrect." (server), /cannot reach the server/ (client.ts:36).
- Banner text: the user's name, "Clinician".
- Paths: `/sign-in`, `/patients`, `/admin`.

**`routes.test.tsx`**
- Heading "Page not found".
- Client: `ApiError` from `detail`, 401 handler, `fetch('/api/patients', undefined)`.

**`components/components.test.tsx`**
- Button classes.
- Field: "Email", /Dose/, described "A number, such as 500 Enter a number.", "Note" without aria-invalid or aria-describedby.
- StatusLabel `status-label--bad`.
- Notice roles.
- Card region "Extracted facts".
- PageHeading h1 plus "Daniel Reyes – CareLoop".
- TabNav: nav "Patient", link "Facts 4 pending" with `aria-current=page`, "Documents".
- Layout: the first link is "Skip to main content" to `#main`, and main has id `main`.

**`components/StatusLabel.test.tsx`**
- Classes `status-label`, `status-label--{tone}`.
- `.status-label__glyph` with the glyphs ◇✓△◆◐○ and ✎ override, `aria-hidden`.
- Legacy tones draw no glyph.
- Inside a button, the name is the words only ("Approved").

**`components/StateMessage.test.tsx`**
- Status `aria-busy`, "Loading facts".
- `.state-message__skeleton` after 300 ms.
- "No documents yet", "Upload the first one with the form.", link "Upload one".
- No `.state-message__text` or `.state-message__action` when absent.
- Alert "Could not load the facts.", "Try again".

**`components/PatientHeader.test.tsx`**
- h1 "Patient", no `term`.
- Title "Facts – Daniel Reyes – CareLoop".
- `.patient-header__identity` /^MRN SYN-00412 · Male$/.
- Status "1 document could not be read. The reasons and Retry are on the Documents tab.", or empty.
- `workCounts` zeros `['0', null]`.

**`components/AuditTrailStrip.test.tsx`**
- "Approved by P. Nair, …" lines.
- Status "Loading history".
- "No history yet."
- Alert, "Try again".
- Toggle "Show history (N earlier)" / "Hide history" with `aria-expanded` and `aria-controls` = the list id.
- "With note: Same drug, brand name."

**`components/CitationChip.test.tsx`**
- Button "Source 1: discharge_lakeview.pdf, page 2", text "1 · p.2".
- Group "Source 1": "discharge_lakeview.pdf · p. 2", "This cites 2 clinician-approved facts from this page.", "Approved by Dr. Priya Nair", the quote in curly quotes.
- Link "Open original: …", text "Open original", `target=_blank`.
- `.citation-chip__print` "[1]" `aria-hidden`.

**`components/DocumentPipeline.test.tsx`**
- Items `['○Queued','○Reading','○Done']`, `['◐Reading']`, `['●Done · 9 facts']`, "Done · 1 fact", "Done", `['△Failed']`.
- `.pipeline__glyph` ×3 `aria-hidden`.
- Buttons "Retry lab.pdf", "Retrying…" (disabled).
- Alert "Could not reach the server."
- No status or aria-live.

**`components/FactCard.test.tsx`**
- Article "metformin 500 mg BID": "Medication", "500" `.num`, "mg" `.fact-card__unit`, "{file} · p. 2", BLOCKQUOTE.
- Status words and glyphs with edge classes `fact-card--ai|human|neutral`.
- "The AI read: …" in `<s>`.
- List "Why it is Unverified".
- "Low AI confidence (0.55)".
- Button named by value with `aria-pressed`; `is-selected`.
- "Note: “not <b>here</b>”".
- List "History".

**`components/ReviewActionBar.test.tsx`**
- Group "Review metformin 500 mg" "Fact 2 of 4".
- Buttons "Approve|Correct|Reject metformin 500 mg" (primary on Approve), "Next" J, "Previous" K, "Use AI values for …" / "Use AI values".
- "Keyboard shortcuts", hidden "Next fact", checkbox "Use keyboard shortcuts".
- Alert. "Undo approving penicillin (rash)", "Dismiss this message".
- Focus returns once the button is enabled.

**`components/SourceViewer.test.tsx`**
- Region "{file} · page N" and "Text of {file}, page N" (`tabindex=0`).
- "Loading the page…".
- `.evidence--selected` with `aria-current=true`; `.evidence--quote`.
- Link "Open the original, page N".
- "Jump to quote".
- `.source-viewer__missing` "This fact’s quote was not found on this page."
- "This page has no text to show." (server).
- /The AI transcribed this text from an image/.
- "Previous page", "Next page", combobox "Page" with options `['1','2']`.
- Status "Showing page 1 of 3.", "Showing page 1.", "Back on page 2 of 3, at the fact’s quote."
- Exactly one `GET /documents/1/pages/2` on open.

**`components/ConflictComparison.test.tsx`**
- Rows /Frequency/ "once daily (differs from the other source)", /^Dose5 mg$/, /^StatusActive$/.
- "High risk · Allergy and medication" `status-label--risk`.
- "Dismissed" `status-label--neutral`.
- Region "penicillin" `conflict-card--neutral`.
- "Show details: penicillin" (`aria-expanded=false`), "Reopen: penicillin".
- `orderConflicts`.

**`pages/PatientListPage.test.tsx`**
- h1 "My patients"; title "My patients – CareLoop".
- Link names = full names; link "1 failed document for Daniel Reyes" with text "1 failed".
- Headers `['Patient','MRN','Facts to review','Possible conflicts','Failed documents','Summary']`.
- Cell texts and exact classes (section 1).
- Summary words "None yet", "Writing…", "Up to date", "Out of date", "Failed".
- "Loading patients" with `aria-busy`.
- "No patients yet", /No patients are assigned to you yet/.
- Alert, "Try again".
- Form "Create patient", buttons "Create patient" and "Cancel".
- Labels /MRN/, /Full name/, /Sex/, "Date of birth" (via fill helper).
- "Enter the full name." as the description.
- Status "Ben Ode is added and assigned to you."
- Alert "The server had a problem."
- Sex options.

**`pages/PatientWorkspace.test.tsx`**
- h1 name. Identity "MRN SYN-00412 · 58 y · Male · Born 2 Mar 1968" with `.patient-header__identity`.
- Breadcrumb nav "Breadcrumb" "Patients / Daniel Reyes"; link "Patients" to `/patients`.
- Title "Timeline – Daniel Reyes – CareLoop".
- "Page not found".
- h1 "Patient" on a failed load; "Try again".
- Work strip `dt`/`dd` texts: "Facts to review: ◇4 to review", "Possible conflicts: ◆2 open", "Failed documents: △1 failed", "Summary: △Out of date", "To do: Nothing waiting", "Summary: ○None yet".
- Links "4 to review", "2 open", "1 failed", "Out of date" with hrefs; tone classes.
- Nav "Patient record" with tab texts (section 1); "Facts 4 to review"; "Documents 2 failed" `aria-current`.
- Status /N documents could not be read\./.

**`pages/DocumentsPage.test.tsx`**
- Link "Documents" `aria-current`.
- Rows by filename link; "Lab report", "20 Oct 2026", "Done · 5 facts", uploader name; href `/api/documents/1/file`.
- /… could not be read/ inside an alert; "Failed"; "Retry {file}"; "Queued", "Reading", "Detecting…"; steps `['●Queued','●Reading','△Failed']`.
- /Selected: rx_northside.pdf/.
- Labels "Document type", "Document date (if known)", /^File/. Button "Upload".
- Status "Uploaded rx_northside.pdf. It is queued for reading." and "clinic_note.pdf is read: 3 facts to review."
- Client errors (section 1); server details shown as-is.
- "No documents yet", "Upload the first one with the form."
- Heading "Upload a document".

**`pages/FactReviewPage.test.tsx`**
- Region "Extracted facts (4)"/"(1)". Link "Facts" `aria-current`.
- Regions "discharge_lakeview.pdf · page 2|3", "labs_1020.pdf · page 1", "Text of …"; link "Open the original, page N"; `.evidence--selected`/`.evidence--quote`.
- Card articles by `factText`; `is-selected`, `aria-pressed`, `fact-card--human|ai|neutral`; "AI · Pending review", "AI · Unverified", "Approved by P. Nair", "Corrected by P. Nair", "Rejected by P. Nair", "Rejected", "Corrected"; "discharge_lakeview.pdf · p. 2"; BLOCKQUOTE; "500" `.num`, "mg" `.fact-card__unit`.
- Group "Review {name}" "Fact 2 of 4".
- /Only approved or corrected facts are used in the summary/; /Only a clinician can approve, correct or reject a fact/.
- Region "Evidence search", searchbox, "Search".
- List "Why it is Unverified"; "This fact’s quote was not found on this page."; "Low AI confidence (0.62)" (only one).
- Buttons "Approve {name}", "Undo approving|rejecting {name}", "Reject {name}", "Reject fact", "Correct {name}", "Save correction", "Approve anyway", "Cancel", "Use AI values for …", "Keyboard shortcuts"; checkbox "Use keyboard shortcuts"; "Next fact".
- Forms "Confirm approving {name}", "Correct {name}", "Reject {name}"; text "This fact is Unverified." (its closest `div` takes focus).
- Labels "Note", /Name/, "Dose", "Taking it now?", "Date", "Document".
- "The AI read: …" in `<s>`; "Note: “…”".
- Status announcements "Approved: {name}." (via `expectAnnounced`, which needs a `role=status` element with exactly that text).
- `aria-keyshortcuts="A"`; localStorage `careloop.reviewShortcuts`=`off`.
- List "History", /Show history/, "Reopened by P. Nair".
- /The AI transcribed this text from an image/; "This page has no text to show."
- "No facts yet", link "Go to Documents"; "Try again".
- POST bodies exact (`{note, acknowledge_unverified}`, `{values, note}`).

**`pages/EvidenceSearch.test.tsx`**
- Searchbox /Search this patient/, "Search" (disabled when blank).
- List "Passages found"; headings "labs_1020.pdf · page 1"; link "Open labs_1020.pdf, page 1" to `#page=1`.
- Status "2 passages found for “potassium level”.", "No passages found for “warfarin”."
- Alert text from the server.
- POST body `{query}` trimmed.

**`pages/ConflictsPage.test.tsx`**
- Region by subject ("penicillin and Amoxil", "metformin", "potassium", "asthma and no asthma"); h2 order of `tabindex` headings.
- Severity labels and classes; "C2"; "Open"; "Resolved" `status-label--human`; "Dismissed"; "Missing info" `status-label--neutral`; "Check · Contradiction the AI found" `status-label--caution`.
- "Allergy: penicillin (rash)", "Lab result: potassium 4.3 (no unit)"; "Compared by class penicillins.", "Compared by generic name amoxicillin, class penicillins."
- Regions "{file} · page N" with `aria-current` quote; links "Open the original, page N"; no button matching /page/ in a conflict.
- Tables, rows /Dose/, /Route/, /Result/; "500 mg (differs from the other source)", "Not stated", "4.3 no unit", `.conflict-fields__differs`.
- Buttons "Show details: X", "Hide details: X", "Reopen: X", "Mark resolved: X", "Dismiss: X", "Reopen conflict: X", "Cancel", "Show history (1 earlier)".
- "Resolved by P. Nair, {dateTime}", "With note: …", /^Dismissed by …/, /^Reopened by …/; reasons text.
- Counts /^Open: 2 · Resolved: 1 · Dismissed: 0\./; /2 drug names are not normalized yet/.
- "No possible conflicts", /The rules run again after each document is read/.
- Alerts (server text); "Try again".
- Labels /Note/, /^Note/, /Why reopen/ with the hints "Say what you confirmed, or why this is not a conflict." and "Say what changed"; `required`.
- Status "Resolved: …", "Dismissed: …", "Reopened: …". Focus on `heading {name}`.
- /Only a clinician can resolve, dismiss or reopen a conflict\./

**`pages/TimelinePage.test.tsx`**
- `time[datetime]` order; link "Timeline" `aria-current`.
- Text "14 Sep 2026 · Discharge summary · discharge_lakeview.pdf", "Diagnoses: type 2 diabetes ✓approved · hypertension ✓approved", "Allergy: penicillin ✓approved", "Medication: metformin 1000 mg once daily ✎corrected", "5 Oct 2026 (uploaded; the document has no date)", "1 fact waiting for review", "2 facts waiting for review".
- /Nothing on the timeline yet/; alert text.

**`pages/SummaryPage.test.tsx`**
- Region "Patient record summary", heading of the same name (it takes focus); link "Summary" `aria-current`.
- "Generated 18 Oct 2026", "by Priya Nair".
- Chips: buttons /^Source / with texts `['1 · p.2','1 · p.2','2 · p.1']`, name "Source 2: rx_northside.pdf, page 1"; group "Source 2"; "rx_northside.pdf · p. 1"; "This cites 1 clinician-approved fact from this page."; link "Open original: …".
- Printed text (with `.citation-chip__button`, `.citation-chip__popover` and `.summary-page__ai-mark` removed) contains "…hypertension.[1]".
- "Rejected and pending facts are not included. 1 sentence was removed by the citation check."
- Region "Sources" items `['[1] discharge_lakeview.pdf, p. 2 · view', …]`; link "View discharge_lakeview.pdf, page 2".
- "Written by Gemini, citing 4 clinician-approved facts" with class `summary-page__ai-mark`; `.summary-page__sentence` count.
- "No summary yet"; buttons "Generate summary", "Generate new summary", "Generate again"; /Writing a new summary/ whose closest `.summary-page__writing` takes focus.
- Status "The new summary is ready: 2 sentences."
- `closest('.notice')` text "This summary is out of date. …"; alert "Asked for by Priya Nair on 20 Oct 2026".
- "Copy to clinic note", "Print"; "Copied to the clipboard, with its sources.", "The browser blocked copying. Select the summary and copy it instead."; clipboard text format.
- "A clinician can generate one once facts are approved."

**`pages/AdminPage.test.tsx`**
- Regions "Users", "Patient access", "Recent audit events".
- Texts "Deactivated", "Active", "Clinician".
- Buttons "Add user" (only one on screen), "Deactivate {name}", "Grant access", "Remove {name}".
- Form "Add a user"; labels /Full name/, /Email/, /Role/, /Initial password/, "Patient", "Add staff".
- Options "Daniel Reyes · SYN-00412"; offered `['Choose a user','Priya Nair (clinician)']`.
- Cells "Nkem Okafor (nurse)"; "10 Sep 2026"; /No staff/.
- Status "Nkem Okafor is deactivated and signed out.", "Priya Nair can now open Amara Osei.", "Nkem Okafor can no longer open Daniel Reyes."
- Audit lines /Priya Nair resolved a conflict \(Daniel Reyes\)/, /Ada Admin deactivated a user/.
- `window.confirm` is used (spied).

## 4. API endpoints, and getting allergies outside the Facts tab

`api` in `api/client.ts:403-500`; all paths are under `/api`.

| Function | Request | Returns |
|---|---|---|
| `health` | GET `/health` | `{status}` |
| `logIn` / `logOut` / `me` | POST `/auth/login`, POST `/auth/logout`, GET `/auth/me` | `User` |
| `users`, `addUser`, `deactivateUser` (admin) | GET/POST `/admin/users`, POST `/admin/users/{id}/deactivate` | `AdminUser` |
| `patients` (admin) | GET `/admin/patients` | `AdminPatient{id,mrn,full_name}` |
| `staffWithAccess`, `grantAccess`, `removeAccess` (admin) | GET/POST `/admin/patients/{id}/assignments`, DELETE `…/assignments/{userId}` | `StaffAccess` |
| `recentAudit(limit=10)` (admin) | GET `/audit?limit=` | `AuditEvent[]` |
| `patientAudit(id, limit=200)` | GET `/patients/{id}/audit?limit=` | component `AuditEvent[]` |
| `assignedPatients` / `createPatient` / `patient` | GET `/patients`, POST `/patients`, GET `/patients/{id}` | `Patient` |
| `documents`, `uploadDocument`, `retryDocument` | GET/POST `/patients/{id}/documents` (multipart), POST `/documents/{id}/retry` | `PatientDocument` |
| `timeline` | GET `/patients/{id}/timeline` | `TimelineEntry[]` |
| `facts` | GET `/patients/{id}/facts` (**no query params sent**) | `ReviewFact[]` |
| `approveFact`, `correctFact`, `rejectFact`, `reopenFact` | POST `/facts/{id}/approve\|correct\|reject\|reopen` | `ReviewFact` |
| `pageText` | GET `/documents/{id}/pages/{page}` | `PageText` |
| `search` | POST `/patients/{id}/search {query}` | `SearchResult[]` |
| `conflicts`, `resolveConflict`, `dismissConflict`, `reopenConflict` | GET `/patients/{id}/conflicts`, POST `/conflicts/{id}/resolve\|dismiss\|reopen {note}` | `ConflictsView` / `Conflict` |
| `summary`, `generateSummary` | GET `/patients/{id}/summary`, POST `/patients/{id}/summaries` | `SummaryView` |
| `documentFileUrl(id)`, `documentPageUrl(id, page)` | plain URLs `/api/documents/{id}/file[#page=N]` | |

The backend has routes the client does not call: `GET /facts/{id}`, `GET /documents/{id}`; query `?status=` on conflicts; `?before_id=` on both audits.

**`Patient` type** (`api/client.ts:131-149`, backend `PatientOut` `backend/app/patients.py:60-70`):
- `id`, `mrn`, `full_name`;
- `date_of_birth: string|null` (YYYY-MM-DD);
- `age: number|null` (computed by the backend);
- `sex: 'female'|'male'|'other'|null`;
- `waiting_count`, `open_conflict_count`, `failed_document_count`, `reading_document_count`;
- `summary_status: 'none'|'generating'|'ready'|'out_of_date'|'failed'`.

It has **no allergy field and no per-kind counts.**

**Facts list endpoint** (`backend/app/fact_review.py:451-466`): `GET /patients/{patient_id}/facts?status=<FactStatus>&status=…&document_id=<int>`. There is **no `kind` filter**. Results are ordered by `document_id`, then `id`.

**Can the frontend get allergies without the Facts tab today?** Yes, but only by fetching more than it needs and filtering on the client. There is no allergy-specific endpoint or field.
1. `api.timeline(patientId)` gives the approved and corrected facts only, each with `kind`. `entries.flatMap(e => e.facts).filter(f => f.kind === 'allergy')` gives the clinician-confirmed allergies (`values.name`, `values.reaction`) with no backend change. Use this for "confirmed allergies".
2. `api.facts(patientId)` gives every fact, including pending, unverified and rejected. Filter on `current.kind === 'allergy'` and the status. The backend can already narrow by `?status=approved&status=corrected`, but `client.ts` sends no params. Adding a `status` (or a new backend `kind`) parameter is a small change to `client.ts:457`, plus one in `fact_review.py` for `kind`.

**Caveats for a header allergy banner:**
- The workspace header loads the patient on every tab change and every 2 s while reading.
- Every tab test's fake backend answers unknown URLs with **404**. A new fetch must fail silently: no `role=alert`, and never the NotFound path.
- Several tests count requests exactly: `DocumentsPage.test.tsx:145` (heading loads), `SourceViewer.test.tsx:70`, `FactReviewPage.test.tsx:235,543` (audit loads), `SummaryPage.test.tsx:172` and `EvidenceSearch.test.tsx:44`. A new header fetch must use a URL other than the ones counted, or those tests change.
- Some tests use singular `findByRole('alert')`/`getByRole('status')`.
- On the Timeline route, an allergy list rendered as `<li>` breaks `TimelinePage.test.tsx:62`.

## 5. Raw colours and font sizes in page files and page CSS

- **Page `.tsx` files:** no inline `style`, no raw colours, no px sizes.
- **Page `.css` files:** no raw colours (every colour is `var(--…)`). No raw `font-size`; `EvidenceSearch.css:25` has `font-size: inherit` (keyword, not a size).
- **Raw font weights**, which the redesign may want to tokenise:
  - `DocumentsPage.css:45` `font-weight: 600`
  - `PatientListPage.css:30` `font-weight: 600`
  - `PatientListPage.css:48` `font-weight: 400`
- **Other raw values in page CSS** (layout, not colour or type):
  - `DocumentsPage.css`: `:8` `1px dashed`, `:11` `120ms`, `:49` `14rem`
  - `EvidenceSearch.css:10` `16rem`
  - `FactReviewPage.css`: `:5` `32rem`, `:20` `48rem`, `:29` `48rem`, `:32` `1px`, `:40` `1px`, `:52` `12rem`
  - `TimelinePage.css`: `:12` `2px`, `:24` `-1px`, `:25` `0.3em`, `:26-27` `0.75rem`, `:28` `2px`
  - `SummaryPage.css:24` `2px`
- **Legacy tokens still used by pages:** none. The styles README says `DocumentsPage.css` still uses `--color-info-*`, but it now uses `--color-system-bg` (`DocumentsPage.css:17`), so that README line is stale.
- **Outside pages, for reference:**
  - `components/ReviewActionBar.css:12` `rgb(0 0 0 / 0.06)` (raw colour)
  - `index.css:14` `font-size: 16px`
  - Legacy `--color-ok/warn/bad-*` used in `components/components.css:79-144` and `components/ReviewActionBar.css:67`
  - Raw font weights in `index.css:27,67,134` and in most component CSS files
