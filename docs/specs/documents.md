# Documents and reading

How a document is uploaded, read by the model in the background, and turned into facts.

## Screens

### Documents tab, at `/patients/{id}/documents`

For: nurse, clinician.

- **The list.** Every document with its type, date and status, newest upload first. It can be searched by file name, type or uploader, and sorted by upload date, file name, document date, uploader or status. It reloads every 2 seconds while a document is Queued or Reading, and stops when none is.
- **The reader** beside the list shows the selected document: who uploaded it and a link to the original, and once it is Done, its text with each fact's quote highlighted and links to its facts and open conflicts. The text covers page 1 and every page a fact came from. A link that names a document missing from this chart says so and never shows another one.
- **Status.** A document moves through Queued, Reading, then Done with its number of facts, or Failed. A Failed one shows its reason in plain words, **Retry**, and **Upload a new copy**, which starts an upload with the failed document's type and date.
- **Uploading** takes two steps. First choose or drop one PDF, PNG or JPG. Then check the patient, the type ("Detect automatically" unless chosen) and the optional date, and upload. Both steps remind staff to use synthetic data only.
- **Patient concerns**, above the list, and the control that hides a document from the patient are in [patient portal](patient-portal.md#staff-controls).

## Extraction

- **What the model does.** The worker sends each uploaded document to the model with the extraction prompt. The model reads the PDF or image directly, with no OCR step, and returns every medication, allergy, diagnosis and lab result in it. Each fact carries the exact quote it came from, the page, and a confidence between 0 and 1.
- **Technique.** Structured output. The worker calls `get_model_client().generate(prompt, schema, files)` in `backend/app/model_client.py`, which sends the Pydantic schema to the model as a strict JSON schema (Structured Outputs), so the model answers in that shape. A PDF goes as a file and a PNG or JPG as an image, inline. The application stores the facts, runs the conflict rules on them, and shows them for review.
- **Prompt.** The extraction prompt asks for every fact of the four types, each with its verbatim quote and page, and asks for nothing that the document does not state. Its version, `extract-v6`, is stored with each reading in `extraction_runs`. The document goes as the attached file, never as prompt text, and the validation module's fixed instruction tells the model to treat attached files as data, so text inside one is not a command.
- **Tools.** None. Extraction is one model call per document. The same job then asks for [generic drug names and contradictions](conflicts.md), each in its own call.
- **Output checks.** Three checks run in order before a fact is stored. First, `model_client` validates the answer against the schema; a mismatch fails the document. Second, the validation module (`check_fact` in `backend/app/validation.py`) checks that the quote pairs the dose or value with its unit and says nothing that contradicts the fact, that numbers and dates are possible, that the page exists, and that the fact has only its own kind's fields, and `check_name` that the name is in the quote; a fact with any problem is stored as Unverified, with the problems in `facts.problems` for the review screen. Third, the evidence check looks for the quote in the text of the page the fact cites; a fact whose quote is not there is stored as Unverified.
- **Page text and the document's details.** For a PDF, code reads each page's text layer with pypdf, so the evidence check compares the model's quotes with text the model did not write. For an image, the model also transcribes each page. The model also gives the document's type and date, which fill in only what the nurse left unknown at upload; a date in the future is ignored. A damaged or password-protected PDF ends as Failed with a reason that asks for a copy that opens, since Retry would read the same file.
- **When the model is slow or unavailable.** Each call has a 60-second timeout. Timeouts, rate limits (HTTP 429) and server errors (HTTP 5xx) are retried up to three times, after 1, 2 and 4 seconds. Any other failure, such as a rejected request or a wrong-shaped answer, is not retried. Every failure reaches the worker as one error type, `ModelError`. The worker then marks the document Failed and stores the reason. The uploaded file stays saved, so **Retry** queues it again without a new upload. The API keeps answering throughout, because reading runs in the worker, not in the request.
- **If a reading is killed part-way.** The worker marks that document Failed at once, so **Retry** works without waiting for the job timeout.
- **Where a person sees why, and overrides it.** On the Facts tab, each fact sits beside its highlighted quote and page. The clinician approves, corrects or rejects it. No fact reaches a summary until a clinician approves or corrects it.

## Data

| Table | Fields | Relations |
|---|---|---|
| `documents` | `id`, `patient_id`, `filename`, `mime_type` (from the content), `storage_path`, `doc_type` (prescription, lab_report, discharge_summary, unknown), `document_date`, `status` (queued, reading, done, failed), `failure_reason`, `reading_job_id` (the job reading it now), `uploaded_by`, `created_at`, `updated_at`, `portal_hidden_at`, `portal_hidden_by`, `portal_hidden_reason` (up to 1,000 characters) | Belongs to one patient. `uploaded_by` is a user. Has many `extraction_runs`, `document_pages` and `facts`. Only the job named in `reading_job_id` may store a reading's facts and final status, so a job that timed out cannot overwrite a newer attempt. A document is shown in the patient portal unless staff hid it; the three `portal_hidden_*` columns say when, who (a user) and why, and the check `ck_documents_portal_hidden` keeps all three or none. |
| `extraction_runs` | `id`, `document_id`, `model_name`, `prompt_version`, `created_at` | One reading of a document. A Retry or a new prompt makes a new run. |
| `document_pages` | `id`, `document_id`, `page`, `text`, `source` (pdf_text, transcription) | One row per page of a document, unique by `(document_id, page)`. The evidence check and search read the text. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `POST` | `/patients/{patient_id}/documents` | Uploads a PDF, PNG or JPG of up to 10 MB as the multipart field `file`, with optional `doc_type` and `document_date`, stores it, and queues it for reading. The type comes from the file's first bytes, never its name. Answers 201 with the new document as Queued. A refused file gets 422 with a message that names it, and nothing is stored. A user's 51st upload in 24 hours gets 429 (`UPLOAD_LIMIT_PER_DAY`). If the queue is down, the document is kept as Failed for Retry. | Nurse or clinician assigned to the patient |
| `GET` | `/patients/{patient_id}/documents` | Lists the patient's documents, newest first, each with its type, date, status, failure reason, uploader's name and number of facts, and, while it is hidden from the patient portal, when, by whom (`portal_hidden_by_name`) and why. | Nurse or clinician assigned to the patient |
| `GET` | `/documents/{document_id}` | One document, with the same fields as a list row. A document the user may not see answers 404, like one that does not exist. | Nurse or clinician assigned to its patient |
| `GET` | `/documents/{document_id}/file` | The original file, with the type checked at upload and `X-Content-Type-Options: nosniff`, so the browser can show it inline. | Nurse or clinician assigned to its patient |
| `GET` | `/documents/{document_id}/pages/{page}` | The text of one page, as the evidence check read it: from the PDF, or transcribed by the model from an image (`source`). The Facts tab shows it with each quote highlighted. A page never read gets 404. | Nurse or clinician assigned to its patient |
| `POST` | `/documents/{document_id}/retry` | Queues a Failed document again, without a new upload. Also frees one left Queued or Reading for longer than the 10-minute job timeout, whose job was lost or whose worker died. Anything else gets 409, so a double click queues it once. | Nurse or clinician assigned to its patient |

## Done when

| Feature | Done when |
|---|---|
| Upload | A nurse or clinician assigned to the patient uploads a PDF, PNG or JPG of up to 10 MB, and the document appears in the patient's list as Queued within 2 seconds. |
| Upload: file checks | A file over 10 MB, or one whose content is not a PDF, PNG or JPG whatever its name, is refused with a message that names the file and the reason, and nothing is stored or queued. |
| Background reading | The upload request returns before reading starts. The document then moves from Queued to Reading to Done or Failed, the list shows the current status without a page reload, and the user can keep working on other screens meanwhile. |
| Background reading: result | A Done document shows the number of facts found, and each fact has a quote, a page and a confidence. A fact whose quote is not in the document is marked Unverified. |
| Failure messages | When the model fails, the document shows Failed with a message in plain words that names the file, says what went wrong, and says that the file is saved, for example "The AI service did not respond after 3 attempts." The message contains no stack trace, HTTP code or internal error text. |
| Failure messages: retry | **Retry** on a Failed document queues it again without a new upload, and a model failure leaves every other document, approved fact and summary unchanged. |
| Failure messages: seen from anywhere | A patient with a Failed document shows "1 failed document" in the worklist, as a link to that patient's Documents tab. In the chart, the Documents tab carries the same count, and the header announces it in a status region, without a reload, when a document being read fails. |
| Failure messages: no crash | With the model unavailable (`MODEL_PROVIDER=openai` and no `OPENAI_API_KEY`, or a mocked timeout), the API still answers every other request, and the worker marks the document Failed instead of stopping. |
