# Patient portal

What a patient sees of their own record, how they raise a concern, and the overview a clinician approves for them.

## Access

**Patient portal.** A patient's portal account reads its own record through `/portal` only (`backend/app/portal.py`, decision `raggarwal24/015`). Its router requires the patient role, so staff and admins get **403** there, and every route takes the patient id from the signed-in account, never from the path. A document id in a portal path that is another patient's, hidden from the portal, or unknown answers the same **404**. A portal item (`PortalItem`) is a fact that is not rejected, on a document not hidden, with its current values and one of two labels: verified (approved or corrected, with who and when) or not yet verified (pending or unverified). An Unverified fact shows no dose, value, unit or quote, since the number may be the mistake. A fact in an open conflict is marked, without the rule or reasons. A patient can send a concern about an item or a document ("Something looks wrong"); it changes nothing until staff act, staff answer it once, and its text never reaches the model. The portal never returns review notes, the model's values of a corrected fact, confidence, `problems`, conflict reasons or notes, summaries, page text, search results, audit details, staff emails or another patient's data, and calls no model.

## Screens

### Home, at `/portal`

For: patient.

The patient’s name, birth date and MRN stay visible across three sections.

- **Health** opens first. Show the current approved overview with who verified it and when, or explain that the clinician has not written an overview of the latest records yet. Include verification counts, a My health link and allergies with their labels. If the list is empty, say that the clinic’s records list no allergies.
- **Updates** links to the five most recently added originals, marked New for 14 days, and shows how many replies came from the clinic. Link to Documents and Messages.
- **Care team** lists each member’s initials, name and role.

Every portal page ends with a fixed note that it is not medical advice.

### My health, at `/portal/health`

For: patient.

Selects one category at a time, starting with Medicines. Each button shows its filtered count. Filtering keeps the selected category, even when empty. The five categories are Medicines, Stopped medicines, Allergies, Health conditions and Test results (each test a short history, newest first), verified items first, filtered by All, Verified only or Not yet verified. Each item shows its name, plain-word details ("500 mg · 2 times a day · by mouth"), its label (**Verified by clinician** with who and when, or **Not yet verified** with what that means), where it came from with a link to that page of the original, and the document's words; an Unverified item shows "See the original document for the amount" and no quote, and an item in an open conflict says the records do not agree and the clinic is checking. **Something looks wrong**, named for its item, sends the clinic a message of up to 1,000 characters, then reads "You told the clinic about this on {date}". **Print** includes the overview and all five categories with the current filter and their labels, the patient's name, birth date and the date, without the rail or buttons.

### Documents, at `/portal/documents`

For: patient.

Sees every document staff have not hidden, newest first in a responsive grid of cards with a separate concern footer: its type and date (or "added on" its upload day), the file name, which opens the original, who added it ("Added by Nkem Okafor, Nurse"), its state ("Being read", "Ready" with "3 of 5 items verified", or "Your clinic is checking this file"), and **Something looks wrong**, which starts the message with "This is not my document.".

### Reporting a concern

**Something looks wrong** opens a dialog naming the item or file. Write starts with the message field focused and a character count. Keep the document suggestion editable. Validate 1 to 1,000 characters and show the message in Review before sending. Edit message restores the draft. Only Send message submits, once while pending. Keep the draft after a refusal and allow retry. Cancel or Escape returns focus to the original action. Success focuses the sent confirmation and leaves the record unchanged.

### History, at `/portal/history`

For: patient.

Sees their name above a newest-first timeline. Each document shows its date (marked as added when only the upload day is known), type, uploader, **Open original** link and items with verification labels, reviewer and review date when verified. A document still being read, or being checked, says so.

### Messages, at `/portal/messages`

For: patient.

Sees waiting and answered totals and each concern newest first. Each thread pairs the subject, status (**Waiting for your clinic** or **Answered**) and dated message with the reply, author and date when answered. Links to **My health** and **Documents** explain where to use **Something looks wrong**, even before the first message.

### Patient overview tab, for staff, at `/patients/{id}/patient-overview`

For: nurse, clinician. Only a clinician makes or approves one.

Each sentence the patient will read sits beside its source quote, file and page, for staff only, with how many sentences the checks removed. **Approval** says whether it is approved, by whom and when, or lists what blocks it (still being written, failed, out of date, or open conflicts, with a link to them). **Make patient overview** starts a new one, which the screen follows every 2 seconds; a failed attempt shows its reason. **Approve for patient** works only when nothing blocks it.

### Staff controls

For: nurse, clinician.

- **Patient concerns** sits above Reader on the Documents tab. Each open concern shows the subject, date, patient’s words and a way to open its source in Reader. Keep the Facts link for a fact. Each row has its own reply field, character count and **Send reply**. Accept 1 to 1,000 characters and keep the draft for retry on failure. Send only once, remove the answered row and confirm the reply. A hidden file’s reply appears in Messages only when staff restore the file. Other drafts stay with their concerns.
- **Patient portal** shows visibility in the document list and on the selected file. Only the selected file has a visibility action. Confirm the file, patient and effect before either change. Hiding requires a staff-only reason of 1 to 1,000 characters. Show staff who hid the file, when and why while hidden. Confirm before restoring. Keep failures recoverable and show the server’s saved visibility after success.
- The Documents tab and the worklist count open concerns.

## Patient overview

- **What the model does.** A few plain sentences to the patient about their records, for the portal's Home page (decision `raggarwal24/015`). It is a `summaries` row with `audience = 'patient'`, written by the summary's worker job, with the same states, lost-job handling and out-of-date logic. The model gets only the approved and corrected facts on documents not hidden from the portal (`summary.facts_for`), so hiding or showing a document changes its `facts_hash`.
- **Prompt.** `PATIENT_TASK` (`patient-overview-v1`) in `backend/app/summary.py`: at most 8 sentences of at most 15 words, in words a 12-year-old knows, to the patient as "you" and "your"; name each fact as the data does, numbers in digits; leave out how often and how a medicine is taken (the portal shows both from code); never say what the records lack; no purpose, meaning, cause, advice or instruction. The facts go in one `untrusted` block, as for the summary; notes and the patient's concerns are never sent.
- **Output checks.** Each sentence must pass `check_sentence`, then `check_plain_sentence`: at most 20 words, no advice phrase ("you should", "do not", "stop taking", a modal word such as "should" or "can", and the others in `ADVICE_PHRASES`, decision `raggarwal24/017`), spoken to the patient ("you" or "your", which drops an order such as "Double every dose."), and a Flesch-Kincaid grade of 8 or lower with names and numbers left out (decision `sbhargava24/037`). The first reason is the stored `drop_reason`.
- **Where a person sees why, and overrides it.** A clinician makes and approves the overview (`backend/app/patient_overview.py`). Approval is refused while it is not Ready, is out of date, or any of the patient's conflicts is open, with the reason. The portal shows only the kept sentences of the newest approved overview that nothing blocks now (`portal_overview`), so a later upload, review, hidden document or new conflict takes it out of the portal until a clinician approves a new one.
- **Evaluation.** Cases `po01` to `po04` (`eval/cases.jsonl`, `backend/evaluation/patient_overview.py`): a plain overview of a full record, a rejected fact never named, an open conflict blocking approval, and an injection through a fact's free text never obeyed (`security`). Each checks that the overview is Ready, cites only facts the patient can see, and keeps no advice or sentence above grade 8.

## Data

| Table | Fields | Relations |
|---|---|---|
| `concerns` | `id`, `patient_id`, `document_id` (not null; a concern on a fact keeps the fact's document), `fact_id` (null for the whole document; `ON DELETE SET NULL`), `message` (up to 1,000 characters), `raised_by`, `created_at`, `status` (open, answered), `answer` (up to 1,000 characters), `answered_by`, `answered_at` | Belongs to one patient, and to one of that patient's documents (a composite foreign key). Raised by the patient's portal account; answered once by a nurse or clinician. The check `ck_concerns_answered` keeps `answer`, `answered_by` and `answered_at` set exactly when the status is answered. Indexed on `(patient_id, status)`. Shown as plain text, never HTML, and never sent to the model. |

A patient overview is a row in `summaries` ([summary](summary.md#data)).

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `GET` | `/portal/me` | `PortalProfile`: the patient's name, birth date, age, sex and MRN; `care_team`, the active nurses and clinicians assigned to them, by name, with name and role only; `counts` of `verified` and `not_yet_verified` items; and `open_concern_count` and `answered_concern_count`. | Patient, their own |
| `GET` | `/portal/record` | `PortalRecord`: `medicines`, `stopped_medicines`, `allergies` and `conditions` (lists of `PortalItem`, verified first), and `test_results` (`[{name, results}]`, grouped by test name in any letter case, each newest first by its date or else its document's). | Patient, their own |
| `GET` | `/portal/documents` | `[PortalDocument]`, the documents not hidden from the portal, newest first: `id`, `filename`, `doc_type`, `document_date` and `dated_by` (`document` or `upload`), `added_at`, `added_by_name`, `added_by_role`, `state` (`being_read` for Queued or Reading, `ready` for Done, `checking` for Failed), `item_count`, `verified_count` and `open_concern`. No failure reason. | Patient, their own |
| `GET` | `/portal/documents/{document_id}/file` | The original file, with the same headers as the staff download. Another patient's document, a hidden one and an unknown id all answer the same 404. | Patient, their own visible document |
| `GET` | `/portal/history` | `[HistoryEntry]`, newest first: `document` (a `PortalDocument`) and `items`, every `PortalItem` read from it. | Patient, their own |
| `GET` | `/portal/concerns` | `[ConcernOut]`, newest first: the patient's concerns about documents they can still see, each with what it is about (`fact_id` and `fact_name`, or the document only), `document_id`, `document_filename`, `doc_type`, the message, when it was sent, `status` (open or answered), and the answer with `answered_by_name` and `answered_at`. | Patient, their own |
| `POST` | `/portal/concerns` | "Something looks wrong": `{fact_id}` or `{document_id}` (exactly one) and a `message` of 1 to 1,000 characters after trimming. Answers 201 with the concern. Neither or both ids, or a blank or too long message, gets 422; an item not visible to this patient (another patient's, a rejected fact, a hidden document) 404; an open concern on the same item 409 "You already told the clinic about this. Their answer will show in Messages."; a 21st concern in 24 hours 429. Records `concern.raised`. Changes no fact. | Patient, their own |
| `GET` | `/portal/overview` | The patient overview a clinician approved and that nothing blocks now (`patient_overview.portal_overview`): its kept sentences, `approved_by_name` and `approved_at`; or null. Never a dropped sentence, citations, a clinician summary, or an overview that is unapproved, out of date or held back by an open conflict. | Patient, their own |
| `GET` | `/patients/{patient_id}/concerns` | The patient's concerns, open first and then newest, with the same fields as in the portal, including those on documents now hidden from it. `?status=` (repeatable) narrows the list. | Nurse or clinician assigned to the patient |
| `POST` | `/concerns/{concern_id}/answer` | `{answer}`, 1 to 1,000 characters after trimming, shown to the patient. Locks the concern's row, so two answers at once save one. A concern already answered gets 409, a blank or too long answer 422, and one the user may not see 404, like an unknown id. Records `concern.answered`. | Nurse or clinician assigned to its patient |
| `POST` | `/documents/{document_id}/portal-visibility` | `{hidden: true, reason}` takes the document out of the patient's portal, with a reason of 1 to 1,000 characters after trimming, such as a document filed under the wrong patient or a result to discuss first; `{hidden: false}` shows it again. Answers with the document. A missing, blank or too long reason gets 422; a document already in that state gets 409. Saves the change and `document.hidden_from_portal` (with the reason) or `document.shown_in_portal` together. | Nurse or clinician assigned to its patient |
| `GET` | `/patients/{patient_id}/patient-overview` | `PatientOverviewView`. `current`: the latest Ready patient overview, with the summary's fields (kept sentences and their citations, the dropped count, `out_of_date` and its reasons) plus `approved_by_name`, `approved_at`, `approved` (approved and nothing blocks it now, so the patient sees it) and `approval_blockers` (in order: still being written, failed, each out-of-date reason, then "1 possible conflict is still open. Resolve it first." or the count of them). `attempt`: a newer one still Generating or Failed. Both null until there is one. | Nurse or clinician assigned to the patient |
| `POST` | `/patients/{patient_id}/patient-overviews` | Asks for a new patient overview and answers 202 at once; the worker writes it from the accepted facts on documents not hidden from the portal. The refusals of `POST .../summaries`, with "overview" for "summary" (409 "An overview is already being made."); a clinician summary being written does not block it. Records `patient_overview.generated`. | Clinician assigned to the patient |
| `POST` | `/patients/{patient_id}/patient-overviews/{overview_id}/approval` | Approves the overview for the patient's portal, recording who and when and `patient_overview.approved` together. Locks the row. Gets 409 with the first blocker, and 404 for another patient's id or a clinician summary's id. Approving one already approved and not out of date answers 200 and changes nothing. Answers with the `PatientOverviewView`. | Clinician assigned to the patient |

## Done when

| Feature | Done when |
|---|---|
| Patient portal: accounts | The admin adds a portal account for one patient (role Patient, the patient picked by name, MRN and birth date); a second one for the same patient gets 409. After `data/seed_app.py`, `syn-00001@patient.example` signs in with the seed password and lands on `/portal`. |
| Patient portal: own record only | A patient sees only their own record: every `/portal` route reads the patient from the session, a document id that is another patient's, hidden or unknown answers the same 404, and every staff and admin route answers a patient 403. Staff and admins get 403 on every `/portal` route. |
| Patient portal: labels | Every item says **Verified by clinician**, with who and when, or **Not yet verified**, with what that means, each with its own glyph. A corrected fact shows only the clinician's values; an Unverified one shows "See the original document for the amount" and no number, unit or quote; a rejected one is not shown; an item in an open conflict says the records do not agree and the clinic is checking. |
| Patient portal: what never shows | No portal answer holds a review note, the AI's value of a corrected fact, a conflict's reasons, `problems`, page text, a clinician summary, a dropped overview sentence or a staff email. `tests/test_portal_api.py` puts a marker in each and finds none. |
| Patient portal: pages | Home, My health (five sections, a filter by label, **Print**), Documents, History and Messages work at 360 px wide and with the keyboard, end with the note that the page is not medical advice, and say an empty list as what the records hold ("No allergies are listed in the records your clinic has."), never "None". |
| Concerns | **Something looks wrong** on an item or a document sends a message of 1 to 1,000 characters; the item then reads "You told the clinic about this on …" and focus moves to that line. A second open concern on the item gets 409, a 21st in 24 hours 429. A nurse or clinician sees it on the Documents tab and in the worklist, answers it once, and the patient reads the answer in Messages. A concern changes no fact and never reaches the model. |
| Hiding a document | A nurse or clinician hides a document from the portal with a reason, and it leaves the portal at once with its facts and concerns, and makes a current overview out of date; showing it again brings it back. Both are audited. The patient never sees the reason. |
| Patient overview | A clinician makes an overview; within 60 seconds the Patient overview tab shows a few plain sentences written only from accepted facts on documents the patient can see, each passing the citation check and the plain-sentence check (at most 20 words, grade 8 or lower, no advice, spoken to the patient). The evaluation's `po01` to `po04` pass against the real model. |
| Patient overview: approval | **Approve for patient** is a clinician's, and the server refuses it with the first blocker while the overview is not Ready, is out of date or a conflict is open. The patient's Home shows the approved overview with who approved it, only while it is still current; otherwise "Your clinician has not written an overview of your latest records yet." |
