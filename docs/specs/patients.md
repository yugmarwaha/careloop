# Patients and the worklist

How staff find a patient, see what needs attention, and open the chart.

## Screens

### Patient worklist, at `/patients`

For: nurse, clinician.

- **Three lists of the user's assigned patients.** The rail switches between them.
  - **Worklist** (the default): patients with something waiting, which is an open conflict, a fact to review, an open portal concern, a Failed document, or a document still being read.
  - **Patients** (`?view=all`): every assigned patient.
  - **Saved** (`?view=saved`): patients bookmarked in this session. Bookmarks are kept in memory only, so a reload or another user clears them.
- **Each row** shows the name, MRN, age and sex; what needs attention, in words with a count; the newest issue in short with its source file (in **Patients**, the summary's status instead); when the newest document was received; and a bookmark. The name opens the chart. A Failed count opens that patient's Documents tab.
- **Expanding a row** shows why the patient needs attention, up to two source quotes that open their original page, and **Review chart**, which opens the matching tab. Outside **Patients**, the first row starts open. Several rows can be open at once, and each stays open through sorting, filtering and automatic refreshes until the user closes it or switches lists. If the quotes cannot load, the row says why and offers **Try again**.
- **Narrowing the list.** Buttons with counts filter by kind of work; Failed and Reading appear only when a patient has one. Search matches a name or MRN, ignoring case and accents, and `/` moves focus to it. The list can also be limited to documents received today or yesterday, and sorted by newest, oldest or name. When nothing matches, **Clear filters** resets the search and filters, not the order.
- **Add patient** opens a dialog that asks for an MRN and a full name, with an optional birth date and sex, reminds staff to use synthetic data only, and assigns the creator. A taken MRN is shown on its field. After adding, the list switches to **Patients** with focus on the new patient's link.
- **Empty lists.** With no assigned patients, the message holds **Add patient**. With nothing waiting or nothing saved, it says so and links to **Patients**.
- The list reloads every 2 seconds while a document is Queued or Reading.

### Patient chart, at `/patients/{id}`

For: nurse, clinician.

Every tab sits under the same header and has its own route. A patient who does not exist and one the user is not assigned to both show Page not found.

- **Header.** A link back to the list the user came from, the name, a bookmark, birth date with age, sex and MRN.
- **Allergies.** Each with its reaction, on every tab. One nobody has reviewed is marked AI-suggested. With none read it says "Allergies not recorded", never "no known allergies". While a document has failed or is still being read, it says the list may be incomplete.
- **Tabs.** Review (`conflicts`), Documents, Facts and Timeline, then Summary and Patient overview. A chart opens on Documents. Tabs carry what waits as counts: open conflicts, Failed documents and open concerns, facts to review, and the summary's status when it is out of date, failed or being written.
- The header reloads on each tab change and after each decision, and every 2 seconds while a document is Queued or Reading. A Failed document is also announced in a status region.

## Data

| Table | Fields | Relations |
|---|---|---|
| `patients` | `id`, `mrn` (synthetic, unique), `full_name`, `date_of_birth`, `sex`, `created_at` | Has many `documents` and `facts`. Staff reach a patient through `patient_assignments`. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `GET` | `/patients` | The user's assigned patients, by name: id, MRN, name, date of birth, age, sex, `waiting_count`, the facts still Pending or Unverified, `open_conflict_count`, the conflicts no clinician has resolved or dismissed, `open_concern_count`, the patient's portal concerns still waiting for an answer, `failed_document_count`, its documents whose reading failed, `reading_document_count`, its documents still Queued or Reading, and `summary_status`: `none` before any summary, `generating` while one is written, `ready` or `out_of_date` for the newest Ready summary (even after a newer attempt failed), and `failed` when no attempt was ever Ready. Also `latest_document_at`, when the newest document was uploaded, and `work_previews`, at most one per kind of work (`conflicts`, `facts`, `concerns`, `failed`, `reading`): the newest one's `issue`, cut to 120 characters, and its `source` file name. | Nurse or clinician, for their assigned patients only; an admin gets 403 and uses `/admin/patients` |
| `POST` | `/patients` | Creates a patient from `mrn` (stored uppercase), `full_name`, and an optional `date_of_birth` and `sex` (female, male or other), and assigns the creator to it in the same transaction, so they can open it at once. Answers 201 with the patient. An MRN already in use gets 409, which says only that the MRN is taken; a blank MRN or name, an unknown sex, or a birth date in the future, gets 422. Records `patient.created`. | Nurse or clinician; an admin gets 403 |
| `GET` | `/patients/{patient_id}` | One patient, with the same fields as a list row (`work_previews` is empty here), for the chart header. An unassigned patient answers 404, like one that does not exist. | Nurse or clinician assigned to the patient |

## Done when

| Feature | Done when |
|---|---|
| Worklist | A nurse or clinician sees only their assigned patients. The worklist holds exactly those with an open conflict, a fact to review, an open concern, a Failed document or a document being read; **Patients** holds all of them. |
| Worklist: a row | A row names the patient, what waits and how much of it, and the newest issue with its source file. Expanding it shows source quotes that open their original page, and leaves other expanded rows open. |
| Worklist: search | Part of a name or MRN finds the patient whatever the case or accents. With no match, the screen says so and offers **Clear filters**. |
| Add patient | A new patient appears in **Patients** with focus on their link, and the creator can open the chart at once. A taken MRN is refused on its field and saves nothing. |
| Chart header | Every tab shows the patient's identity and allergies, and the header follows a decision without a page reload. |
