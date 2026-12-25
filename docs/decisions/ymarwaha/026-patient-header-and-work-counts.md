# 026: A patient header with a work strip, tab badges and list cells from one set of counts

- **Date:** 2026-12-02
- **Status:** Accepted; the work strip is replaced by the tab badges alone in `034`
- **Checkpoint:** UX redesign, steps 4 and 5 (`docs/ux-redesign.md`)

## Context

The workspace heading was a `PageHeading`: the name, then "SYN-00412 · 58 y · Male". What waited on the patient showed only in the patient list, and a Failed document showed as a separate amber notice under the heading (`023`). The tabs carried no counts, though the mock-ups draw them and `Patient` already has `waiting_count`, `open_conflict_count`, `failed_document_count` and `summary_status`. The list painted every zero green, used the legacy `ok`, `warn` and `bad` tones, and said "Loading patients…" in a bare sentence.

## Decision

- **`PatientHeader` replaces the heading.** It wraps `PageHeading`, so the `<h1>` and the browser title keep one source. Under the 24 px name: "MRN SYN-00412 · 58 y · Male · Born 2 Mar 1968" in tabular figures, leaving out what is not known.
- **A work strip (`<dl>`) under the identity.** One term over each status: Facts to review, Possible conflicts, Failed documents, then Summary. Each status links to its tab. The open tab's own item is plain text, since a link to the page you are on leads nowhere. Counts of zero are left out, and with none left the strip says "Nothing waiting". The summary item always shows.
- **The Failed signal is a work-strip item, not a notice.** `023`'s announcement stays: a `role="status"` line that is on the page from the start says "1 document could not be read. The reasons and Retry are on the Documents tab." Its words do not change with the tab, so moving between tabs announces nothing new, and polling does not repeat it.
- **Tab badges from the same counts.** Facts, Possible conflicts and Documents get a `StatusLabel` with the count and its unit in hidden text, so the tab reads "Facts 4 to review". `TabNav` already had a `badge` prop and did not change.
- **One module decides the words and tones.** `components/patientWork.ts` holds `workCounts(patient)` and `SUMMARY_LABELS`. The list cells, the strip and the badges all read from it, so they cannot disagree. Facts to review are `ai`, since the model proposed them. Open conflicts are `risk`. Failed is `caution`, as `020` says. For the summary, Up to date is `human` because it is written only from clinician-reviewed facts, Out of date and Failed are `caution`, Writing… is `info`, and None yet is `neutral`.
- **A zero is quiet.** The list shows a muted "0" with no pill or glyph, so only real work draws the eye. A green zero claimed that someone had confirmed something.
- **The list's states use `StateMessage`.** Loading is a busy status region. Empty says "No patients yet" and moves **Create patient** into the message, so the page never has two buttons with that name. A failed load gets **Try again**, and so does a failed workspace heading.
- **The list table looks intentional.** Rows have more padding, a hover tint (`--color-selected-row`) and no last border. The name is the row's strongest text at 18 px, with age and sex muted under it. The MRN and counts use tabular figures.

## Rejected

- **"N high risk" in the strip.** `Patient` has only the open count, not counts by tier. Fetching every conflict to split them would cost one request per heading load for a number the Conflicts tab already shows.
- **Keeping the Failed notice beside the strip.** It said the same thing twice, in two places, in the same colour.
- **The whole strip inside the status region.** Every approval changes "4 to review", so each decision would be announced twice: once by the Facts tab and once by the header.
- **Announcement words that change with the tab** (`023`'s "The reasons and Retry are below." on Documents). A status region reads changed text, so every switch to or from Documents would announce the failure again.
- **Showing zero counts in the strip.** Four pills reading "0" are noise, and the calm "Nothing waiting" is the one thing the reader needs to know.
- **Copying the tone maps into each screen.** That is how the list and the heading would drift apart. One general function also gives the badges for free.
- **Link names such as "4 facts to review, open the Facts tab" through `aria-label`.** The name must contain the visible words (WCAG 2.5.3), and in the `<dl>` the term already gives the context.

## Consequences

- Every open conflict counts as red, though decision `020` keeps red for C1 to C3. A per-tier count on `Patient`, such as `high_risk_conflict_count` from `conflicts.py`, would let C4 and C5 counts take neutral and caution. There is a `TODO` in `patientWork.ts`, and it needs an issue.
- `patientDetails` in `format.ts` has no caller now. `ageAndSex` and `formatDate` build the identity line.
- The hand checks in `docs/accessibility.md` for the patient list and workspace heading were run on the old markup. They need running again on the new header and list.
