# Clinician summary

How the cited summary is written from accepted facts, checked and kept current.

## Screens

### Summary tab, at `/patients/{id}/summary`

For: nurse, clinician. Only a clinician asks for one.

The summary is written from approved and corrected facts and grouped by kind: medications, allergies, diagnoses and lab results, or **Clinical summary** for a sentence that mixes kinds. The line under the title says it is AI-written, from how many verified facts, when and for whom. Each sentence shows its date, when its facts share one, and numbered citations that open the cited facts with their quote, who verified them, and a link to the original page. A **Sources** list names every page cited.

The screen follows a new summary while it is written. A failed attempt shows its reason above the last good summary, and an out-of-date one says why. **Copy to clinic note** copies plain text with the sources; **Print** prints the summary and sources only.

## Writing and checks

- **What the model does.** When a clinician asks, the worker sends the model the patient's approved and corrected facts, with each correction in place of the model's values, and the model writes a short summary for the clinician: at most 15 sentences, medications first, then allergies, diagnoses and lab results. Each sentence lists the ids of the facts it states.
- **Technique.** Structured output. The worker calls `model_client.generate(TASK, SummaryDraft, untrusted=...)` in `backend/app/summary.py`; `SummaryDraft` is a list of sentences, each with its `text` and `fact_ids`. Writing runs in the RQ worker, so `POST /patients/{id}/summaries` answers 202 at once and the screen asks again every 2 seconds until the attempt is Ready or Failed.
- **Prompt.** `summary-v3`: use only the facts in the data block; list each sentence's fact ids, and name each fact a sentence states by its name in the data; add no diagnoses, causes, advice, doses, dates or numbers of your own, and write every number in digits as the facts give it; when two facts disagree, state both and do not choose. The facts go in one `untrusted` block, one JSON object per line, with each fact's document name and date. The clinicians' notes are never sent.
- **Tools.** None. A summary is one model call.
- **Output checks.** First, `model_client` validates the answer against `SummaryDraft`. Then the citation check, `check_sentence` in `backend/app/validation.py`, runs on each sentence and drops it if it is empty, cites no fact, cites a fact outside the approved and corrected set, or states a number that none of its cited facts gives, so a made-up dose, value or year is caught. It then checks names. Each cited fact must be named in the sentence, by its name, the name the model read before a correction, or its generic name, so a sentence about penicillin cannot borrow the citation of a kidney diagnosis. And the sentence must not name anything else in the patient's record, of any status, or any drug in the normalization cache (`known_drug_names`) that none of its cited facts goes by, so "metformin and lisinopril" citing only metformin is caught, as is a rejected fact. One distinctive word of a name is enough to name a cited fact ("diabetes" for "type 2 diabetes mellitus"); an uncited name must appear whole (`raggarwal24/013`). Every sentence is stored with `kept` and `drop_reason`; only kept ones are shown, with the count of dropped ones. A summary with no kept sentence fails.
- **Out of date.** A summary stores the patient's newest document id and a SHA-256 of its facts' ids and values. Each read compares them with the record now, and the screen gives the reasons: a newer document, or facts reviewed since.
- **When the model is slow, wrong or unavailable.** The same 60-second timeout and three retries as extraction. Any failure ends the attempt as Failed with a reason in plain words, and the last Ready summary stays and is shown. With no approved or corrected fact, the request gets 409 and no model call is made. One attempt runs at a time per patient.
- **Limits.** The checks cannot catch a wrong word between the right names and numbers, such as "stopped" for "started" or "rash" for "hives". The number check can drop a correct sentence that adds a count, such as "three medications", and the name checks one that uses an abbreviation the facts do not ("CKD") or mentions a fact it does not cite. The clinician reads each sentence with its sources, and the evaluation's `summary` cases measure how often each happens.
- **Where a person sees why, and overrides it.** Each sentence carries numbered citations that show the cited facts and link to the original page. A clinician who disagrees corrects or rejects the fact on the Facts tab and generates again; **Copy to clinic note** gives them the text, with its sources, to edit in their own note.

## Data

| Table | Fields | Relations |
|---|---|---|
| `summaries` | `id` (the order of attempts), `patient_id`, `audience` (clinician or patient, default clinician), `status` (generating, ready, failed), `failure_reason`, `requested_by`, `created_at`, `finished_at`, `model_name`, `prompt_version`, `last_document_id` and `facts_hash` (what it was built from), `approved_by` and `approved_at` (a patient overview's approval) | One attempt at a patient's summary, for the clinician (the Summary tab) or for the patient (a patient overview, decision `raggarwal24/015`). Belongs to one patient and to the clinician who asked for it. Has many `summary_sentences`. It is out of date when the patient has a newer document, or its facts no longer match `facts_hash`: the approved and corrected facts, and for a patient overview only those on documents not hidden from the portal. At most one attempt per patient and audience is Generating: a partial unique index (`uq_summaries_one_generating`) refuses a second. |
| `summary_sentences` | `id`, `summary_id`, `position`, `text`, `fact_ids` (JSONB list), `kept`, `drop_reason` | One sentence the model wrote, in order, unique by `(summary_id, position)`, with the facts it cites. Only kept sentences are shown; dropped ones keep the citation check's reason. |

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `POST` | `/patients/{patient_id}/summaries` | Asks for a new summary and answers 202 at once; the worker writes it from the approved and corrected facts. Records a `summary.generated` audit entry. Gets 409 while another is being written, also when two requests come at once, since the database lets only one insert a Generating attempt, and when there is no approved or corrected fact. An attempt still Generating 10 minutes after it was asked for (the job timeout) lost its job, so it is Failed first and does not block a new one. If the queue is down, the attempt is saved as Failed with the reason. | Clinician assigned to the patient |
| `GET` | `/patients/{patient_id}/summary` | `current`: the latest Ready summary, with its kept sentences, each sentence's citations (fact, document, file name and page), how many sentences the citation check dropped, and whether it is out of date and why (a newer document, or facts reviewed since). `attempt`: a newer attempt that is still Generating or has Failed, with its reason. An attempt still Generating past the 10-minute job timeout, whose worker died or whose job was lost, is Failed by this read, with the reason that it was still not written after 10 minutes. Both are null until there is one. | Nurse or clinician assigned to the patient |

## Done when

| Feature | Done when |
|---|---|
| Summary | A clinician asks for a summary, and within 60 seconds the screen shows sentences written only from approved and corrected facts, using the corrected values, each with numbered citations that link to the cited document page. Pending, Unverified and rejected facts never appear. |
| Summary: citation check | A sentence that cites no fact, cites a fact outside the approved and corrected set, states a number none of its cited facts gives, does not name a fact it cites, or names a fact or drug it does not cite is not shown, and the screen says how many sentences were removed. |
| Summary: out of date | After a new upload or a later review, the summary says it is out of date and why, until a clinician generates a new one. |
| Summary: failure | When the model fails, the attempt shows Failed with a reason in plain words, and the last good summary stays on the screen below it. When the worker dies or the job is lost, the attempt shows Failed 10 minutes after it was asked for, and **Generate again** works. |
| Summary: copy and print | **Copy to clinic note** puts the sentences, their source numbers and the list of sources on the clipboard as plain text. **Print** prints the summary and its sources without the app's header, tabs or buttons. |
