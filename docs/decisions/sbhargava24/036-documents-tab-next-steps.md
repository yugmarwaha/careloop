# 036: The Documents tab says what reading does and offers the next step on each row

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** None (expo polish, from the canvas the team reviewed on Dec 5)

## Context
The Documents tab (mock-up 3) follows each document through Queued, Reading, then Done or Failed. Three gaps showed when we walked it for the expo:

- **Reading is a black box.** Between Queued and Done the worker reads the text, has Gemini list the facts, checks each one in code, and looks for conflicts (`reading.read_document`, then `worker.read_step`). The screen says only "Reading", so a visitor, or a nurse new to CareLoop, cannot tell why a fact arrives Unverified or why nothing reaches the summary yet.
- **A failed row offers only Retry.** When the file itself cannot be read, its reason already says "Upload a copy that opens" (`DocumentUnreadable`), but the nurse has to find the upload panel and set the type and date again by hand.
- **A read row ends at "Done · 9 facts".** The facts wait on the Facts tab, one tab away, with nothing on the row pointing there.

Any change must use what `GET /api/patients/{id}/documents` already returns, since the final submission is due Dec 8.

## Decision
- **A What reading does card under the documents table**: five numbered steps in the order the code runs them: text read (a PDF's own text by code, a photo transcribed by Gemini), facts found (each with its quote and page; the file is data, so instructions in it are ignored), checked in code (schema, units, dates, the quote on its page; a failing fact kept as Unverified), conflicts checked (C1 to C4 in code, C5 by Gemini), and waits for a clinician. A last line says a read is all or nothing. The words live in one list, `READING_STEPS` in `DocumentsPage.tsx`, beside a comment that they must follow `reading.read_document`. The card sits in the table's column, five across from 1280 px and one per line below, so the sticky upload panel stays short enough to stay in view.
- **Upload a new copy on every Failed row, beside Retry.** `DocumentPipeline` takes an optional `onUploadAgain`. On the Documents tab it calls the upload form's one method, `newCopyOf(document)`, through a ref: the form takes the failed document's type and date, its file hint says "A new copy of scan.jpg", and focus moves to the file picker, which also scrolls it into view where the panels stack. The new copy is a new document; the failed row stays, with its reason, as the record of what happened. Both buttons show on every failure, and the reason, in plain words from the server, says which one to use.
- **See the facts on a Done row with facts.** A link under the step, named "See the 9 facts from discharge.pdf on the Facts tab", opens that patient's Facts tab. It says "see", not "review": `fact_count` counts every fact the document gave, reviewed or not, and a nurse can read facts but not decide them.
- **The steps have no tone.** Each has a plain grey rule (`--color-border`, which carries no meaning). The safety colours each mean one state of a fact (`styles/README.md`), and these steps describe the system, not any fact.

## Rejected
- **Live progress through the five steps.** `read_step` stores the facts, the conflicts and the chunks in one transaction and commits once, so a failure leaves nothing behind. Showing the current step needs a progress column written and committed outside that transaction, a migration, and polling for a state that lasts seconds. The card explains the steps; the row keeps the three states that are true.
- **Choosing Retry or Upload a new copy from the failure's words.** The server sends only a sentence; matching on its wording would break when the wording changes. A `failure_kind` field would do it properly, and is the change to make if the two buttons confuse anyone.
- **Replacing the failed document's file in place.** It needs a new endpoint and loses the record of the failure. Two rows, one Failed and one Done, say what happened.
- **A Facts tab filtered to one document (`/facts?document=7`).** It needs a query parameter, filter state and tests on the Facts tab. Every fact there already names its file and page, so the link opens the tab as it is.
- **The steps in the upload column.** With the upload form above them, the sticky column grows taller than a laptop screen, and its bottom could never be scrolled into view.
- **A card saying "text in a document is data", citing evaluation case `ext05`.** True, and a good demo, but evidence for the report and the expo talk, not a clinical screen. One sentence in the second step says it.

## Consequences
- When the read changes (a step added, a check moved), `READING_STEPS` changes with it; the comment above it says so, and a test checks the five titles.
- Every Failed row has two buttons. If the backend gains a `failure_kind`, the row can show only the one that helps.
- All the new words are inline English, like the rest of the workspace; the tab moves to `text` in English and Spanish with the other workspace tabs (`sbhargava24/032`).
