# 011: The timeline is one entry per document, built from the same accepted facts as the summary

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** YT4CP8

## Context
Mock-up 7 shows the patient's record over time: each source document, its date, and what it said. The spec asks for "approved facts in date order". Facts have their own optional `fact_date`, documents have an optional `document_date`, and many facts are still waiting for review at any moment.

## Decision
- One entry per document, oldest first, holding that document's approved and corrected facts. The clinician sees which source said what, as in the mock-up.
- An entry is dated by the document's date. A document without one is placed by its upload day, and the entry says so (`dated_by: "upload"`), so a guessed order is never shown as fact.
- A document with facts still pending or unverified is listed with their count, and those facts stay hidden until a clinician accepts them. Rejected facts never appear.
- "Accepted facts" is one query, `fact_review.accepted_facts`, moved out of `summary.py`, so the summary and the timeline can never disagree on which facts count.
- Turning a fact into words (`factText` in `frontend/src/facts.ts`) and naming document types (`documentTypeName` in `format.ts`) are shared, so the review screen writes facts the same way.

## Rejected
- **One entry per fact, ordered by `fact_date`.** Most facts have no date of their own, so the order would mix real dates and guesses, and the source of each line would be lost.
- **Show waiting facts, marked as pending.** A clinician reading the timeline could take an unchecked Gemini value as part of the record. The count says something is missing without showing it.
- **Leave undated documents out.** A prescription with no date would vanish from the record.
- **A second copy of the accepted-facts query in `timeline.py`.** A later change to which statuses count (say, a new "confirmed" status) would update one and not the other.
- **The mock-up's "Started" and "Changed" verbs.** They need a comparison across documents, which the conflict rules do; the timeline names the kind instead ("Medications:").

## Consequences
- The conflict badges in the mock-up ("conflict open", "resolved") need Devansh's conflicts API (DT4CP6); an entry can show them by joining on the fact ids.
- The mock-up names the provider ("Lakeview Regional"); documents have no provider field, so the entry shows the file name.
