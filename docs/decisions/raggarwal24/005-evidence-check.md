# 005: The evidence check matches a quote in any case and across line breaks

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** RT4CP5

## Context
Gemini gives each fact a quote and a page. Only a quote that is really on that page is evidence; one the model made up or misplaced must not look checked. The page text is the PDF's own text layer, read by pypdf, which breaks lines wherever the page did, or for an image Gemini's transcription. The review screen highlights each quote in the same text (`004`).

## Decision
- `check_evidence` in `backend/app/validation.py` runs on every fact after `check_fact`. A quote that is not on its page adds "The quote is not on page N." and the fact is stored Unverified, never dropped.
- The match ignores case and treats any run of spaces or line breaks as one space. Nothing else is loosened: words, punctuation and their order must be as on the page. The review screen highlights by the same rule, so a fact that passes is always highlighted.
- A page with no text, such as a scan saved as a PDF, cannot show any quote, so its facts are Unverified with "Page N has no text to check the quote against."
- A blank quote or a page past the end is already reported by `check_fact`, so the evidence check does not repeat it.

## Rejected
- **An exact substring match.** A quote that runs across a line break in the PDF, or that Gemini wrote with other capitals, would fail although it is on the page.
- **A fuzzy match (edit distance or token overlap).** It would pass a quote with a changed number, such as 20 mg for 40 mg, which is the mistake the check exists to catch.
- **Searching every page when the cited one fails.** The page is part of the evidence the clinician opens; a quote found elsewhere is still a wrong citation.
- **Passing facts whose page has no text.** They would look checked when nothing was checked.

## Consequences
Every hand-labelled quote in `data/labels.json` passes, and a test keeps it so. A scan saved as a PDF yields only Unverified facts; transcribing such pages with Gemini, as for images, is the fix if the synthetic data gains one. A PDF whose text layer splits a word with a hyphen at a line end fails the match; none of ours does.
