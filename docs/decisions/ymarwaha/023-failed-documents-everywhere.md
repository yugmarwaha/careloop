# 023: Failed documents are counted in the patient list and shown on every workspace tab

- **Date:** 2026-12-02
- **Status:** Accepted; the workspace notice is replaced by the header's work strip in `026`
- **Checkpoint:** none (patient-safety fix)

## Context
A document whose reading failed shows its reason and **Retry** only on the Documents tab. A nurse who uploads and moves to another tab or patient never learns that it failed, and the patient's record then silently lacks that document's facts.

## Decision
- `PatientOut` gains `failed_document_count` and `reading_document_count` (Queued or Reading). Both come from `documents.status_count`, a correlated subquery like `conflicts.open_count`, so the list stays one query and what each status means stays in `documents.py`.
- The patient list has a **Failed documents** column: "1 failed" in a pill, as a link to that patient's Documents tab, and "0" otherwise. The link's name adds "document for Daniel Reyes" for screen readers, so a list of links still says whose it is. Its tone is amber (`warn`), as decision `020` gives Failed documents: the file is saved and Retry works.
- The workspace shows a notice under the heading on every tab when the patient has Failed documents, with a link to Documents (on the Documents tab itself it points to the reasons below). The notice sits in a status region that is on the page from the start, so a failure found by a reload is announced; `Notice` gained `live={false}` so it is not read twice.
- Polling reuses the Documents tab's rule (`ymarwaha/010`): the heading's patient loads again every `POLL_MS` while `reading_document_count` is above zero, and stops when it is zero. It also loads on each tab change, and when the Documents tab uploads or retries (`reloadPatient` in the workspace context), since either changes the counts.

## Rejected
- **Counting in the browser from `GET /patients/{id}/documents`.** One request per patient on the list, and the meaning of Failed in two places.
- **Polling the heading all the time.** Requests while nothing can change, which is most of the time.
- **A toast when a document fails.** It disappears, is easy to miss, and is lost on a reload; the count and notice stay until Retry or a new reading.
- **Only the patient list.** A nurse working inside the workspace would still not see it.
- **Red for the count.** Decision `020` keeps red for patient harm; a failed reading is a task, not harm.

## Consequences
- While a document is being read on the Documents tab, the tab and the heading each poll every 2 seconds: two small requests instead of one, for less than a minute.
- The patient list does not poll; it shows the counts as of its last load, like its other columns.
