# 016: C1 compares dose, frequency and route separately, each with its own reason

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT3CP2

## Context

C1 flags one drug written differently in two documents. It must catch a real difference (metformin 500 mg against 1000 mg, amlodipine once against twice daily) and must not flag the same thing written two ways (BID against twice daily, 0.075 mg against 75 mcg, the decoys in `data/labels.json`). The clinician also has to see what differs without reading both documents.

## Decision

Two medication facts for one drug, in different documents, neither stopped, are compared field by field: the dose after converting g, mg and mcg to one unit, `times_per_day`, and the route after code strips a leading "by" and maps common spellings (PO, mouth and orally to oral; the DT5CP1 recordings show Gemini writes both "by mouth" and "mouth"). Each field that differs adds its own plain-words reason to the one C1. A field is compared only when both facts have it. The rules read the values in use now (`Fact.current()`) of every fact that is not rejected.

## Rejected

- **Compare the amount per day (dose times `times_per_day`).** 500 mg BID and 1000 mg once daily give the same amount, but they are different instructions for the patient, and the clinician has to know which one is meant.
- **One reason, "the entries differ".** The clinician would have to compare both documents by hand to find out which field differs.
- **Treat a field missing on one side as a difference.** That is C4's job, and the same gap would be flagged twice.
- **Compare two entries in the same document.** A document that lists a drug twice is usually a taper or a schedule, and both lines are already beside each other on the fact review screen.

## Consequences

Decoys pass without a special case, because the units and frequencies are compared as values. Doses whose units do not convert ("1 tablet" against "500 mg") and frequencies code does not know ("as needed") are not compared, so they can miss a conflict but never invent one; the limits are listed in `docs/specs/conflicts.md`. A new route spelling needs one entry in the route map. The extraction scorer already has its own map, `ROUTES` in `backend/evaluation/extraction.py`, without "mouth"; `DT4CP5` moves the mapping into `backend/app/facts.py`, beside `parse_frequency`, so the rules and the scorer share one.
