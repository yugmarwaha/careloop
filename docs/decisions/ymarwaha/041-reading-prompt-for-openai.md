# 041: Tighten the reading prompt for the OpenAI model

- **Date:** 2026-12-25
- **Status:** Accepted
- **Checkpoint:** none (after the course)

## Context
Recording the 24 synthetic documents with `gpt-6.1-terra`, starting from Gemini's prompt (`extract-v2`), showed four mistakes over successive recordings. It listed "No known allergies" as an allergy on several discharge summaries, which the allergy strip would have shown in red as an allergy. It turned "stopped: high potassium" into a lab result. It left out the document date on every lab report, which puts them out of order on the Timeline. Asked for that date, it then dropped the date from the results themselves on some.

## Decision
- `extract-v6` says each of these in one sentence: a no-allergy statement is not an allergy, a reason given in passing is not a lab result, and a lab report's collection date is both the document's date and every result's `fact_date`.
- Code also drops an allergy whose whole name only says there are none (`reading.is_no_allergy_statement`). A prompt can be ignored, and this mistake is the one a clinician could act on. Nothing is stored for it, so the header still says "Allergies not recorded".

## Rejected
- **The prompt alone.** It worked on all 24 documents, but one slip puts a false allergy in the header.
- **Storing it as a "no known allergies" record.** Only a clinician's record may say that (`AllergyBand`); a model reading one document may not.
- **Relaxing the labels to match the model.** The labels were right.

## Consequences
- The recordings score 1,158 of 1,158 labelled items, but the prompt was tuned on those same documents, so that is not an estimate for new ones. `docs/evaluation.md` says so.
- `is_no_allergy_statement` matches a fixed list of phrases. A new wording ("denies allergies") gets past it and needs adding.
