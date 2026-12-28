# Patient portal design

> Built, and kept as a record. Where it names `docs/spec.md`, see [`../specs/`](../specs/README.md).

**Goal:** A patient signs in and sees their own record. That means every document the clinic uploaded, what CareLoop read from each one, and their history over time. Every item is labelled **Not yet verified** or **Verified by clinician**. The patient can tell the clinic when something looks wrong and read the answer. On the Home page, a short **patient overview** in plain words, written by Gemini and approved by a clinician, explains what the verified records say.

**Design:** `docs/decisions/raggarwal24/015-patient-portal.md` gives the design and the options rejected. It supersedes the printed patient sheet (`sbhargava24/031`) and keeps that record's AI overview as the patient overview. Read both first, then `sbhargava24/004` (sign-in and access), `sbhargava24/015` (route access tests), `sbhargava24/028` (empty is not "none"), and `raggarwal24/001` and `002` (audit log and fact review). Before PP7 to PP9, also read `raggarwal24/003`, `012`, `013` and `014` (the summary).

**Architecture:**
- A fourth role, `patient`. A portal account is a `users` row with `patient_id` set.
- `backend/app/portal.py` is the one module that decides what a patient sees. It holds every `/portal` endpoint, guarded on its router by `require_role(Role.patient)`, and takes the patient id from the signed-in user, never from the path.
- `backend/app/concerns.py` holds the patient's "Something looks wrong" messages and the staff's answers.
- Documents gain a "hidden from the portal" state that staff set.
- The frontend gains a `/portal` area for the patient role, an `/account` page for every role, and staff controls for concerns and hiding.
- The patient overview is the one model call. It is a `summaries` row with `audience = 'patient'`, written by the summary's worker job with its own task. Every sentence passes the citation check and a plain-sentence check. A clinician approves it in a new **Patient overview** staff tab, and the portal shows it only while it is approved and current. `backend/app/patient_overview.py` holds its approval and endpoints.

**Stack:** FastAPI, SQLAlchemy 2, Alembic, Pydantic 2; React, TypeScript, Vite, Vitest. No new dependency.

## Rules for every task

- One task is one commit (`.claude/rules/commits.md`): code, its tests, and every README, `docs/spec.md` row and `CLAUDE.md` line it makes stale. Tests, `ruff check`, `mypy`, `npm run lint`, `npm run typecheck` and `npm test` pass before each commit.
- The patient id in a portal request comes only from `user.patient_id`. A document or fact id in a portal path or body that is not the user's patient's, or is hidden from the portal, or is a rejected fact, answers **404**, the same as one that does not exist.
- Every staff route answers a patient **403**. Every `/portal` route answers staff and admins **403**, and anyone signed out **401**. `backend/tests/test_access_api.py` lists every route from the app and fails until a new route has an access class, so each step that adds a route classifies it there.
- Every change of state saves its audit entry in the same commit (`record_audit`).
- What a patient never receives in any answer: review notes, a corrected fact's AI values, conflict rules, reasons or notes, `confidence`, `problems`, summaries, page text, search results, audit details, other patients' data, and staff emails. Of the summaries table, the portal returns only the kept sentences of an approved, current patient overview: never a clinician summary, a dropped sentence, citations, or an overview that is not approved or is out of date. The tests in `patient-build-plan.md` put `CANARY` in each of these and check that no portal answer contains it.
- Text from patients and staff is shown as plain text, never as HTML. The ESLint rule from `raggarwal24/011` covers the new pages; each page's test feeds markup into each kind of text.
- Patient-facing words are plain and fixed in the frontend, except the overview's sentences, which pass the plain-sentence check and a clinician's approval. The portal gives no advice, no reference ranges, and no "high" or "low".
- 16 px base text, WCAG 2.1 AA contrast, keyboard use with visible focus, labelled controls, usable at 360 px wide. Focus and status announcements follow `raggarwal24/010`.
- Synthetic data only.

## What the patient sees

The portal has its own rail in `Layout.tsx`: **Home**, **My health**, **Documents**, **History**, **Messages**, **Account**, and **Log out** in the top bar. Every page ends with this fixed note:

> This page shows what your records say. It is not medical advice. Do not change or stop a medicine without talking to your clinician. If something here looks wrong, tell your clinic with "Something looks wrong".

**The two labels** (component `VerificationLabel`) appear on every item:
- **Verified by clinician**, followed by "Dr. Priya Nair, 3 Dec 2026". A corrected fact adds "Your clinician corrected what the computer read."
- **Not yet verified**, followed by "Read from your document by computer. Your clinician has not checked it yet."

Each label has its own colour and glyph, so colour is never the only sign.

**An item** (component `PortalItem`) shows:
- the name as the record gives it
- its details in plain words:
  - a medicine: "500 mg", "2 times a day", "by mouth", or "Stopped" when `active` is False
  - an allergy: the reaction
  - a test result: "7.2 %" or the text, and the date
- the label
- "From: Lab report, 2 Oct 2026, page 2". This links to the original file at that page.
- the quote: "Your document says: '…'"
- **Something looks wrong**

An item whose `amount_hidden` is true (an Unverified fact) shows "See the original document for the amount" in place of the dose or value, and shows no quote. An item in an open conflict adds "Your records do not agree about this. Your clinic is checking it." An item with an open concern shows "You told the clinic about this on 4 Dec 2026", in place of the button.

| Page | Route | What it shows |
|---|---|---|
| Home | `/portal` | The patient's name, birth date and MRN. **Your overview**: the approved patient overview's sentences, with the Verified by clinician label and who approved it and when. When there is none, or it is out of date: "Your clinician has not written an overview of your latest records yet." Allergies next, labelled, with an empty list as "No allergies are listed in the records your clinic has." Counts: "12 items verified by your clinician, 3 not yet verified". **What's new**: the 5 newest documents, each marked New when it was added in the last 14 days. **Your care team**: each active assigned staff member's name and role. When any concern has an answer, a line links to Messages: "Your clinic answered 1 message." |
| My health | `/portal/health` | Five sections: **Medicines** (current), **Stopped medicines**, **Allergies**, **Health conditions**, and **Test results**. Test results are grouped by test name, newest first, so one test reads as a short history ("HbA1c: 7.2 % on 2 Oct 2026, 7.9 % on 3 Jun 2026"). Verified items come first within each section. A filter shows All, Verified only or Not yet verified (radio buttons, All by default). **Print** prints the overview (when there is one) and the sections with their labels, the patient's name and birth date, and the date printed, with no rail or buttons. An empty section says "No {medicines, stopped medicines, allergies, health conditions, test results} are listed in the records your clinic has." |
| Documents | `/portal/documents` | Every document that is not hidden, newest first. Each row shows its type in words, its date (or "Added on" with its upload day), who added it ("Nkem Okafor, Nurse"), its state, and "3 of 5 items verified". The states are "Being read" (Queued or Reading), "Ready" (Done) and "Your clinic is checking this file" (Failed). The file name opens the original. **Something looks wrong** on a document offers "This is not my document" as the first suggested message. |
| History | `/portal/history` | One entry per document, newest first. Each entry has its date, type, who added it, and every item read from it with its label and who verified it. A document still being read says so. A Failed document shows the same words as the Documents page. |
| Messages | `/portal/messages` | The patient's concerns, newest first: what it was about (item name or document), their message, when they sent it, and its state ("Waiting for your clinic" or "Answered"), with the answer, who wrote it and when. |
| Account | `/account` (every role) | The user's name, email and role, and **Change password**: the current password, then the new one twice, at least 12 characters. |

**Something looks wrong** opens a form in place: a text area (1 to 1,000 characters, with a counter) and **Send to my clinic**. On success, focus moves to the item's line "You told the clinic about this…", and the status region says "Sent to your clinic." The refusals (one already open, 20 in a day) are shown on the field in plain words.

## Data model changes

| Table | Change |
|---|---|
| `users` | `role` gains `patient` (text column, no enum migration). New `patient_id` (FK `patients.id`, nullable, unique). Check constraint `ck_users_patient_role`: `(role = 'patient') = (patient_id IS NOT NULL)`. |
| `documents` | New `portal_hidden_at` (timestamptz, nullable), `portal_hidden_by` (FK `users.id`, nullable) and `portal_hidden_reason` (varchar 1000, nullable). Check constraint: all three set or none. |
| `concerns` (new) | `id`, `patient_id` (FK), `document_id` (FK, not null), `fact_id` (FK `facts.id`, nullable, `ON DELETE SET NULL`, so a concern outlives a re-read), `message` (varchar 1000), `raised_by` (FK users), `created_at`, `status` (open, answered), `answer` (varchar 1000, nullable), `answered_by` (FK users, nullable), `answered_at` (nullable). Check: `status = 'answered'` exactly when `answer`, `answered_by` and `answered_at` are all set. Index on `(patient_id, status)`. |
| `summaries` | New `audience` (clinician or patient, default clinician, not null), `approved_by` (FK `users.id`, nullable) and `approved_at` (nullable). The index `uq_summaries_one_generating` becomes one per `(patient_id, audience)`, so a clinician summary and a patient overview can be written at once. A patient overview's `facts_hash` covers only accepted facts on documents not hidden from the portal. |
| `audit_log` | New actions: `concern.raised`, `concern.answered`, `document.hidden_from_portal`, `document.shown_in_portal`, `patient_overview.generated`, `patient_overview.approved`. A portal account's `user.created` carries `patient_id` in its details. |

## API changes

| Method | Path | What it does | Who |
|---|---|---|---|
| `POST` | `/auth/password` | `{current_password, new_password}`. Answers 204 and ends the user's other sessions. A wrong current password gets 422 "Your current password is not right.", a new one under 12 or over 1,024 characters 422, the same password 422. | Any signed-in user |
| `POST` | `/admin/users` | Also takes `patient_id`, which is required for role `patient` and refused for any other role (422). A patient who already has an account gets 409 "This patient already has a portal account." An unknown patient gets 422. | Admin |
| `GET` | `/admin/users` | Each user gains `patient_id` and `patient_name` (null for staff). | Admin |
| `GET` | `/portal/me` | `PortalProfile`: name, birth date, age, sex, MRN, `care_team` (`[{name, role}]`, active assigned staff, by name), `counts` (`verified`, `not_yet_verified`), `open_concern_count`, `answered_concern_count`. | Patient |
| `GET` | `/portal/record` | `PortalRecord`: `medicines`, `stopped_medicines`, `allergies`, `conditions` (lists of `PortalItem`), and `test_results` (`[{name, results: [PortalItem]}]`, tests by name, results newest first). | Patient |
| `GET` | `/portal/documents` | `[PortalDocument]`, newest first: `id`, `filename`, `doc_type`, `document_date`, `dated_by` (`document` or `upload`), `added_at`, `added_by_name`, `added_by_role`, `state` (`being_read`, `ready`, `checking`), `item_count`, `verified_count`, `open_concern`. | Patient |
| `GET` | `/portal/documents/{document_id}/file` | The original file, with the same headers as the staff download. | Patient, own visible document |
| `GET` | `/portal/history` | `[HistoryEntry]`, newest first: `document` (a `PortalDocument`) and `items` (`[PortalItem]`). | Patient |
| `GET` | `/portal/concerns` | `[ConcernOut]`, newest first. | Patient |
| `POST` | `/portal/concerns` | `{fact_id}` or `{document_id}` (exactly one), and `message`. Answers 201 with the concern. Refusals: a blank or too-long message gets 422; an item not visible to this patient gets 404; an open concern on the same item gets 409 "You already told the clinic about this. Their answer will show in Messages."; a 21st concern in 24 hours gets 429. | Patient |
| `POST` | `/documents/{document_id}/portal-visibility` | `{hidden: true, reason}` (reason 1 to 1,000 characters) or `{hidden: false}`. Answers with the document, and gets 409 when the document is already in that state. | Nurse or clinician assigned |
| `GET` | `/patients/{patient_id}/concerns` | The patient's concerns, open first and then newest, each with its item's name, document and fact ids, the message, and the answer. `?status=` narrows the list. | Nurse or clinician assigned |
| `POST` | `/concerns/{concern_id}/answer` | `{answer}` (1 to 1,000 characters). It locks the row, and gets 409 when the concern is not open. Answers with the concern. | Nurse or clinician assigned |
| `GET` | `/patients/{patient_id}/patient-overview` | `PatientOverviewView`: `current` (the latest Ready overview, with its kept sentences and their citations, dropped count, `out_of_date_reasons`, `approved_by_name`, `approved_at`, `approved` (approved and still current) and `approval_blockers`) and `attempt` (a newer Generating or Failed one). | Nurse or clinician assigned |
| `POST` | `/patients/{patient_id}/patient-overviews` | Asks for a new overview, 202. The same refusals as `POST .../summaries`, with "overview" in place of "summary". Records `patient_overview.generated`. | Clinician assigned |
| `POST` | `/patients/{patient_id}/patient-overviews/{overview_id}/approval` | Approves a Ready, current overview with no open conflict. Gets 409 with the first blocker, and 404 for another patient's id or a clinician summary's id. Records `patient_overview.approved`. Approving one that is already approved and current answers 200 and changes nothing. | Clinician assigned |
| `GET` | `/portal/overview` | The approved, current overview's kept sentences, `approved_by_name` and `approved_at`, or null. | Patient |
| `GET` | `/patients`, `/patients/{id}` | Each patient gains `open_concern_count`. | Unchanged |
| `GET` | documents list and one | Each document gains `portal_hidden_at`, `portal_hidden_by_name` and `portal_hidden_reason`. | Unchanged |

`PortalItem` has these fields:
- `fact_id`, `kind`, `name`
- `verification` (`verified` or `not_yet_verified`), `verified_by_name`, `verified_at`, `corrected`
- `amount_hidden`, `dose`, `dose_unit_text`, `how_often`, `how_taken`, `active`, `reaction`, `value`, `value_text`, `value_unit_text`, `date`
- `quote` (null when `amount_hidden`)
- `document_id`, `doc_type`, `document_date`, `page`
- `in_open_conflict`, `open_concern`

All values are the fact's current values (`fact_review.current_values`).

## Build

The build is split into tasks PP1 to PP15, one commit each, in [`patient-build-plan.md`](patient-build-plan.md), with the files, tests and docs for each task.

## For the evaluation and accessibility reports

The patient overview is the portal's one model call, and PP13 adds its cases. The reports also cover these:
- **Correctness of what the patient sees.** For SYN-00001 and SYN-00003, review some facts (approve, correct, reject, leave some pending, one Unverified), then check the portal against the staff Facts tab:
  - every non-rejected fact appears once, with the right label and reviewer
  - corrected values, not the AI's, are shown
  - no Unverified number is shown
  - hiding a document removes it everywhere
- **Access.** `test_access_api.py` covers it automatically. By hand, try another patient's document id in the file URL as a patient.
- **Accessibility**, against WCAG 2.1 AA, at 360 px and at desktop width:
  - the labels are told apart without colour
  - keyboard order through items and the concern form
  - focus after sending a concern
  - screen-reader names for **Something looks wrong** (each one names its item: "Something looks wrong with metformin")
  - the print view
- **Plain language.** Read the fixed texts and a few approved overviews aloud. They give no advice beyond the closing note.

## Later

- Caregiver or proxy accounts.
- Spanish portal text through `samarth/theme-language`'s messages, once merged. Names stay as written.
- A sign-in attempt limit (threats A8 and P8).
