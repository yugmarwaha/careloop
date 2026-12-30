# Fact review and timeline

How a clinician checks each extracted fact against its source, and how accepted facts read over time.

## Screens

### Facts tab, at `/patients/{id}/facts`

For: nurse, clinician. Only a clinician decides; a nurse reads the same facts and evidence.

- **The list** groups facts by kind, for all documents or one, and shows those waiting, verified or all. It opens on the first fact waiting for review, or on the fact or document a link names (`?fact=12`, `?document=3`). A link to a fact that is not there says so.
- **The inspector** shows the selected fact: its value, the quote with its file and page, its status and who decided it, why it is Unverified, the AI's confidence only when it is below 0.8, the AI's original value on a corrected fact, and its history from the audit log. A fact the patient raised a concern about shows the patient's message.
- **The source** beside it shows the page's text with every quote highlighted and the selected one outlined.
- **Deciding.** One bar approves, corrects (every field of the kind) or rejects the fact, the last two with an optional note; moves to the previous or next fact; and undoes a decision. Focus moves to the next fact still waiting. The keys A, C, R, J and K do the same while focus is in the list or the inspector, and can be turned off.
- **Unverified facts.** Approve on a verified fact is one click or key. On an Unverified one it opens a confirmation that names the reasons and links the original page, and only **Approve anyway** approves, which no key does.
- **Search documents** opens the [evidence search](search.md) dialog over the Inspector, including when no facts are available.

### Timeline tab, at `/patients/{id}/timeline`

For: nurse, clinician.

One stop per document, by its date, or by its upload day, which it says. Oldest comes first, and the order can be reversed. Choosing a stop shows that document's accepted facts by kind, each marked Verified or Corrected, with a link to its original page. The source quote appears beside the fact when its words differ from the fact's own. A document with facts waiting for review says how many and links to them.

## Data

| Table | Fields | Relations |
|---|---|---|
| `facts` | `id`, `run_id`, `document_id`, `patient_id`, `status` (pending, unverified, approved, corrected, rejected), `times_per_day`, `dose_unit`, `value_unit`, `normalized_name`, `drug_class`, `extracted` (JSONB: the model's values, quote, page, confidence), `correction` (JSONB: the clinician's values, note, who, when), `problems` (JSONB: why the fact is Unverified, in plain words) | Belongs to one run, document and patient. The database refuses a fact whose patient or run does not match its document. The fields come from `Fact` in `backend/app/facts.py`. |
| `fact_reviews` | `fact_id` (the key), `reviewed_by`, `reviewed_at`, `note` | The latest review of one fact: who decided, when, and why. The decision itself is `facts.status`. A new decision replaces the row, and an undo (`reopen`) deletes it; the audit log keeps the earlier ones. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `GET` | `/patients/{patient_id}/facts` | The patient's facts, by document and then in extraction order. Each has its document's name, its status, the model's values with the quote, page and confidence (`extracted`), the correction if any, the values in use now (`current`), whether approving it needs an acknowledgement (`needs_acknowledgement`: it is Unverified, or its values failed a check), and the latest review (who, when, note). `?status=` (repeatable) and `?document_id=` narrow the list. | Nurse or clinician assigned to the patient |
| `GET` | `/facts/{fact_id}` | One fact, with the same fields. A fact the user may not see answers 404, like one that does not exist. | Nurse or clinician assigned to its patient |
| `POST` | `/facts/{fact_id}/approve` | Accepts the model's values, with an optional `note` (up to 1,000 characters). Approving a corrected fact drops the correction. A fact that `needs_acknowledgement` also needs `acknowledge_unverified: true`, the clinician's confirmation that they checked it against the original; without it the answer is 422 with the reasons in plain words, and nothing is saved. Saves the status, the review and an audit entry together (with `acknowledged_unverified` and the reasons, for an acknowledged one), and answers with the fact. Repeating the current decision gets 409. | Clinician assigned to its patient |
| `POST` | `/facts/{fact_id}/correct` | Stores the clinician's `values` beside the model's, which stay unedited, with an optional `note`. The kind cannot change, numbers and dates must make sense, and values equal to the current ones are refused, each with 422 and a message in plain words. | Clinician assigned to its patient |
| `POST` | `/facts/{fact_id}/reject` | Keeps the fact out of the summary and the timeline, with an optional `note`. Repeating it gets 409. | Clinician assigned to its patient |
| `POST` | `/facts/{fact_id}/reopen` | Undo: puts an approved, corrected or rejected fact back to waiting for review, Unverified when the model's values failed a check and Pending otherwise, with no correction and no review, and an optional `note`. Records `fact.reopened`, whose details keep under `undone` what it took back, and answers with the fact. A fact already Pending or Unverified gets 409. | Clinician assigned to its patient |
| `GET` | `/patients/{patient_id}/timeline` | The patient's approved and corrected facts, one entry per document, oldest first. An entry is dated by the document's date, or by its upload day when it has none (`dated_by`), and counts its facts still waiting for review (`waiting_count`) without showing them. A document with neither, such as one whose facts were all rejected, has no entry. | Nurse or clinician assigned to the patient |

## Done when

| Feature | Done when |
|---|---|
| Fact review | A clinician assigned to the patient sees each fact of a read document beside the text of its page with the quote highlighted, and approves, corrects or rejects it. The inspector then shows the new status, the clinician's name, the time and the note, without a reload. |
| Fact review: correction | A correction is stored beside the model's values, which stay unchanged and shown. It cannot change the fact's kind, and one whose number or date makes no sense, or that changes nothing, is refused with a message in plain words and saves nothing. |
| Fact review: changing a decision | Any decision can be replaced by another, so a wrong approval is fixed from the same screen. Repeating the current decision gets 409 and records nothing. |
| Fact review: roles | A nurse sees the same facts and evidence with no actions. Approve, correct or reject from a nurse or an admin gets 403, and from a clinician not assigned to the patient 404. |
| Fact review: Unverified | A fact that failed a check is labelled Unverified with each reason in plain words, and can still be approved, corrected or rejected. |
| Fact review: approving an Unverified fact | Approve on an Unverified fact sends nothing; it opens a confirmation in the inspector with focus on the reasons, announces it, and only **Approve anyway** approves, while Cancel gives focus back to Approve. The API refuses the approval with 422 and saves nothing unless it carries `acknowledge_unverified: true`, and the `fact.approved` audit entry of an acknowledged one records the acknowledgement and the reasons. Approve on a verified fact stays one click. |
