# 026: A patient header with a work strip, tab badges and list cells from one set of counts

- **Date:** 2026-12-02
- **Status:** Accepted; the work strip is replaced by the tab badges alone in `034`
- **Checkpoint:** UX redesign, steps 4 and 5 (`docs/ux-redesign.md`)

## Context

The chart hid pending work that the patient list already knew about. A separate failure notice repeated the same information, and green zeroes implied that someone had verified an absence of work.

## Decision

Build the patient identity and page title together. Label the MRN and show age, sex and birth date when known. Derive list cells, work links and accessible tab counts from one `patientWork.ts` mapping of waiting facts, open conflicts, failed documents and summary status.

Use AI, risk and caution indicators respectively for the three counts. Keep zeroes quiet in the list and omit them from the work strip. Keep summary status visible, distinguishing clinician-reviewed inputs, stale or failed output, work in progress and no summary. Link only to other tabs. Include visible labels in accessible names (WCAG 2.5.3).

Retain the persistent failure announcement from `023`, with identical wording across tabs. Offer retry after a failed load and a single Create patient action in the empty list.

## Rejected

- Duplicate tone maps could drift. A second failure notice and repeated zero badges competed with actual work.
- Announcing the full strip repeated decisions already announced by Facts. Changing the failure message on tab switches repeated the same warning.
- Calling the open count “high risk” would misstate its meaning. Obtaining severity totals separately meant an extra request per heading load.

## Consequences

The aggregate risk color included C4 and C5 despite `020`. Separating them required per-tier counts from the API. The revised list and header needed fresh manual accessibility checks. Decision `034` later removed the strip.
