# 013: A summary sentence must name its facts, and only its facts

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** RT9CP3 (a gap found in the submission check)

## Context
The citation check (`003`, `007`) kept a sentence that cites an approved fact and states no number its cited facts do not give. Many facts have no number: an allergy, a diagnosis, a medication without a dose. So "Allergic to penicillin" citing a kidney diagnosis was kept, and so was "Takes metformin and lisinopril" citing only metformin, though lisinopril had no source, or was a fact the clinician rejected. The evaluation could not show it: the summary cases check the kept sentences for words they must or must not contain, not each sentence against its own citations.

## Decision
`check_sentence` runs two name rules after the number rule, so a made-up number keeps its own reason.
- **Each cited fact is named.** The sentence must contain one distinctive word of a name the fact goes by: its current name, the name Gemini read before a correction, or its generic name from normalization. "Diabetes" names "Diabetes mellitus type 2", and "metformin" names a fact read as "Glucophage XR". A word is distinctive when it has at least three characters, is not a number, and is not in `_GENERIC_NAME_WORDS` ("type", "stage", "disease", "chronic" and the like). A name with no distinctive word, such as "pH", must appear whole. A plural counts.
- **No uncited name.** The sentence must not contain, as whole consecutive words, any name in `record_names`: every name of every fact of the patient, whatever its status, and every name in the `drug_aliases` cache (`normalization.known_drug_names`). A name that is part of a cited fact's name, or contains one, is skipped, so the generic name of a cited brand does not count against it.
- The prompt asks the model to name each fact it states by its name in the data, and its version is now `summary-v3`.
- A dropped sentence is stored with its reason, such as "It names lisinopril, which none of its facts is.", and counted on screen, as before.

## Rejected
- **Every word of a cited fact's name.** "The patient has type two diabetes" would lose to "Diabetes mellitus type 2" for want of "mellitus". Clinical names are long and paraphrased; one distinctive word is enough to tie the sentence to the fact.
- **Any word of an uncited name.** "Kidney" would then catch every sentence near a kidney diagnosis. An uncited name must appear whole, which errs toward keeping a paraphrase.
- **A drug list of our own, or a medical vocabulary such as RxNorm.** A new dependency and data to keep current. The patient's own record and the names CareLoop has already normalized cover the drugs a summary of this patient is likely to name.
- **Asking the model to check its own sentences.** The check must not depend on the model that wrote the sentence.
- **Dropping the whole summary for one sentence.** As in `003`: drop only that sentence and say how many were dropped.

## Consequences
A correct sentence can now be dropped for an abbreviation the facts do not use ("CKD", "HbA1c" for "hemoglobin A1c"), or for naming a fact it does not cite. Dropping fails safe, and the summary cases' kept-sentence counts show how often it happens: they need a rerun with `summary-v3` (`docs/evaluation.md`, Summary, Limits). A wrong word between the right names and numbers, such as "stopped" for "started", still passes; the clinician reads each sentence with its sources. The C5 contradiction check (`check_contradiction`) does not use the name rules yet. The evaluation's `sum01` can no longer fail on "lisinopril" through the summary, since the citation check drops that sentence first; its scorer is tested with the check turned off.
