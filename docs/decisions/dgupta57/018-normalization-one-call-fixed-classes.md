# 018: Normalize a document's uncached names in one call, into a fixed list of classes

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT3CP2

## Context

C1 needs one name for one drug ("Glucophage XR" and "metformin"), and C2 needs an allergy and a medication to share a name or a class (penicillin V and amoxicillin). The model gives both, but a class it writes freely ("penicillin antibiotics", "penicillins") would not compare, and a model call per name would slow every reading.

## Decision

`DrugClass` is a fixed enum of the classes C2 needs (`penicillins`, `cephalosporins`, `sulfonamides`, `macrolides`, `fluoroquinolones`, `tetracyclines`, `nsaids`, `opioids`, `ace_inhibitors`, `statins`) plus `other`, which never matches. It is the schema's type, so Gemini can only choose from it. Medication and allergy names are both normalized. All of one document's names that are not cached (`015`) go in one call, each in its own `untrusted` block, under its own `PROMPT_VERSION`. A failure leaves the document Done, the facts without a generic name, and the rules comparing those names as written.

## Rejected

- **A free-text class.** Two spellings of one class would never match, so C2 would depend on wording.
- **One call per name.** About five names per document, each with its own 60-second timeout and retries.
- **Ask for generic names in the extraction prompt.** The cache would be bypassed, a name could get a different answer in each document, and every change to the class list would change extraction's prompt and its recordings.
- **Fail the document when normalization fails.** Its facts are good, and losing them over a name lookup is worse than comparing by the name as written for a while.
- **Look names up in RxNorm.** It needs an outside service or a large data set that the stack does not have, and it does not classify allergens such as "Grass pollen".

## Consequences

Adding a class means adding an enum value and bumping the normalization prompt version, which makes every cached entry stale. A class that is not on the list falls in `other` and is not matched by class, only by generic name. Sending several names in one call lets one name try to steer the others; names over 100 characters are never sent. That threat is N1 in `docs/threat-model.md`, and a steered answer cached for every patient is N2.
