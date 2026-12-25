# 015: Cache drug names by the name as written, shared by every patient, tagged with the prompt version

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT3CP1

## Context

Rules C1 and C2 compare drugs by generic name and class, which only the model can give for names written many ways ("Glucophage XR", "metformin ER"). The same names come back in nearly every document, and the same name must get the same answer each time, or a conflict would come and go between readings.

## Decision

`drug_aliases` maps a name as written, lowercased with spaces collapsed, to its `generic_name` and `drug_class`, with the `model_name` and `prompt_version` that answered. One entry serves every patient, because a drug name is not patient data. An entry made under an older `prompt_version` counts as not cached: the next reading asks again and replaces it.

## Rejected

- **No cache.** A model call for every name in every document is slower and costs more, and a name could get two answers in two documents.
- **A cache per patient.** It would hold the same answers many times, and the answers depend only on the name.
- **Entries that never go stale.** A fix to the prompt would leave every old answer in place.

## Consequences

Reading a document asks the model only about names it has not seen. A wrong answer is wrong for every patient with that name until its row is deleted or the prompt version changes, and a name planted in one document could try to steer the answer for others. Both threats, and how each is reduced, are N1 (steering) and N2 (a wrong entry for every patient) in `docs/threat-model.md`.
