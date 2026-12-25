# 004: Review against the page text the check read, and cite pages, not facts

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** RT4CP6, RT4CP8

## Context
The fact review screen (mock-up 4) shows each fact beside its source with the quote highlighted, so a clinician decides with the evidence in view. The backend stored each page's text (`document_pages`) for the evidence check but had no endpoint for it, and Gemini gives a quote and a page, not character offsets. The summary screen (mock-up 6) shows sentences cited to their sources, while the worker writes the summary in the background (`003`).

## Decision
- **The source is the page text.** A new `GET /documents/{id}/pages/{page}` returns the text the evidence check read, from the PDF's text layer or Gemini's transcription of an image (`source`, which the screen states). The screen renders it as text, never HTML, and links to the original file at `#page=N` for comparison.
- **Quotes are found on the page by one rule**, in `frontend/src/evidence.ts`: any case, and any run of spaces or line breaks counts as one space, because a PDF's text layer breaks lines anywhere. Every quote on the page is marked; the selected fact's is stronger and outlined, so it is told apart without colour. A quote that is not found is said in words.
- **Approve is one click; Correct and Reject open a form in the row** with an optional note. A correction sends every field of the kind, starting from the values in use. After a decision, the selection moves to the next fact in the document still waiting.
- **A reviewed fact keeps the decisions it has not had**, as `002` allows: an approved fact can be corrected or rejected, a corrected one can go back to the AI's values (labelled **Use AI values**, since approving drops the correction), a rejected one can be approved or corrected. Nurses see the same screen without actions.
- **The screen opens on the first fact waiting for review**, with a document picker that counts each document's waiting facts.
- **The summary screen asks again every 2 seconds while an attempt is Generating.** A failed attempt shows its reason above the last good summary; an out-of-date summary says why, with **Generate new summary**.
- **Citations are numbered per page, in order of first use.** A sentence citing two facts from one page shows [1] once; the Sources card lists each page with a link to it.
- **Copy to clinic note copies plain text**: each sentence with its numbers, then the sources, under a line saying the AI wrote it from clinician-reviewed facts. **Print** uses a print stylesheet that keeps the summary, the sources and any notice, and drops the header, tabs and buttons.

## Rejected
- **Showing the PDF itself with highlights (pdf.js).** A large dependency, a second text extraction that could disagree with the one the check used, and nothing for images, which have no text layer.
- **Character offsets from the backend.** Gemini returns none, and adding them would change the shared `Fact` schema (`ymarwaha/004`) for one screen.
- **Hiding the actions on reviewed facts, as the mock-up draws.** A mistaken approval could then not be fixed from the screen that made it, though the API allows it.
- **Numbering citations per fact.** One discharge summary page would show as [1][2][3]; the reader opens pages, not fact ids.
- **Copying rich text with links.** Clinic note systems take plain text, and links into CareLoop would not open there.

## Consequences
The conflicts screen can show both sides with `highlight()`. The quote-on-page check (RT4CP5) must match by the same rule, or a fact it passes could show as "not found". Two parts of the mock-ups are not built: the pending count on the Facts tab, which needs a count in `PatientWorkspace`, and the summary's **Earlier versions** list, which has no endpoint.
