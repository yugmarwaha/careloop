# 042: A fact's name must appear in its quote

- **Date:** 2026-12-25
- **Status:** Accepted
- **Checkpoint:** none (after the course)

## Context
In the OpenAI fairness run, one reading of SYN-00001 gave the diagnosis "Hyperglycemia acceptance testing." with the quote "Hyperglycemia". The quote was on the page, so the evidence check (`raggarwal24/005`) passed and the fact looked checked. The name is what the lists, the conflict rules and the summary use.

## Decision
`validation.check_name` runs on every reading beside `check_evidence`, with the same matching (any case, any run of whitespace). A name that is not in its quote adds "The name is not in the quote." and the fact is stored Unverified, never dropped.

## Rejected
- **Replacing the name with the quote.** A quote is often a whole line, and code would be guessing.
- **A fuzzy match.** It would pass a near-miss drug name, which is the dangerous case.

## Consequences
All 324 recorded and hand-labelled facts pass, so it raises no false alarm there. A model that expands an abbreviation ("HTN" to "Hypertension") will be marked Unverified; the clinician can still approve it.
