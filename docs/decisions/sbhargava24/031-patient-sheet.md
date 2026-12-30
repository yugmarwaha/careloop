# 031: A patient sheet the clinician checks and prints

- **Date:** 2026-12-05
- **Status:** Superseded by `raggarwal24/015` (a patient portal)
- **Checkpoint:** None yet (the plan's tasks get checkpoint IDs in `docs/schedule.md` once they have owners)

## Context

The clinician summary assumed clinical knowledge. The team wanted a patient explanation without advice or unreviewed claims. With roughly two days before the Dec 8 submission, the design reused existing safeguards.

## Decision

Propose a printed sheet handed over at the visit. Build medicines, allergies, conditions and test results directly from accepted facts. Preserve names, doses and units. Use code for plain-language frequency and route, headings, empty states and the advice disclaimer. Describe only what the records contain.

Gemini writes only the overview from approved or corrected facts marked untrusted. Apply `check_sentence` for citations, numbers and names, then `check_plain_sentence` for advice, a 20-word limit and grade 8 readability excluding names and numbers. Drop failed sentences and retain them for evaluation.

Reuse the summary worker, states, lost-job recovery and freshness checks. Separate `summaries` by audience with one generating job per patient and audience. Require clinician approval of a ready, current sheet without open conflicts. Record approver and time in `patient_sheet.approved`. Nurses may print an approved sheet. Stop printing after a change invalidates it.

## Rejected

- Portal accounts added credential, recovery and access risks beyond the deadline. Printing the clinical summary left the language and review problems unresolved.
- Lists alone lacked an explanation. Generated lists risked changing doses. A second writer duplicated safeguards.
- Conflicting values left patients to choose a dose. Nurses lacked clinical approval authority. Spanish output needed independent language and citation checks.

## Consequences

Test audience isolation, list accuracy, readability, advice rejection and conflict blocking. Address wrong-patient printing and injection through free text. Limit identifying details to synthetic name and birth date. [The portal](../raggarwal24/015-patient-portal.md) later retained the overview safeguards.
