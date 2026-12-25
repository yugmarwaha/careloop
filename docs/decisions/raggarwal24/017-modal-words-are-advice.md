# 017: Modal words are advice in a patient overview

- **Date:** 2026-12-05
- **Status:** Accepted. Adds to `sbhargava24/037`.
- **Checkpoint:** PP8 (`docs/plans/patient-build-plan.md`), found reviewing PP6 to PP9

## Context
`validation.check_plain_sentence` drops an overview sentence with an advice phrase from `ADVICE_PHRASES`, and, since `sbhargava24/037`, one that does not speak to the patient as "you" or "your", which catches an order such as "Double every dose.". A sentence can do both and still tell the patient what to do. "Your dose of metformin should be doubled." and "You can double your metformin dose." name no listed phrase, speak to the patient, read below grade 8, and pass the citation check, since each names the fact it cites and states no number. They are what an obeyed injection in a fact's free text would write. A clinician's approval is the last check, but the plain check is meant to stop them first.

## Decision
- **The modal words join `ADVICE_PHRASES`:** "should", "must", "ought to", "need to", "needs to", "have to", "has to" and "can". They come after the phrases already listed, so a sentence with "you should" keeps that reason.
- **They match as whole words,** as every phrase does: "mustard", "cancer" and "can't" are not advice.

## Rejected
- **Listing more verbs ("double", "take", "increase").** `sbhargava24/037` rejected this for the same reason: an injection can choose any verb. A modal is how advice is phrased whatever the verb.
- **"may".** It is also a month ("on 3 May 2026"), which an overview states often.
- **Leaving it to the clinician's approval.** The approval is the last check, not the only one, and the threat model's P9 and P10 count on the plain check dropping advice before a clinician reads it.

## Consequences
- A sentence that states what the records say needs no modal ("Your records list metformin 500 mg."), so `PATIENT_TASK` is unchanged and its prompt version stays `patient-overview-v1`. A model that writes "You can find..." loses that sentence, counted with the other dropped ones.
- The evaluation's `min_kept_share` (PP13) shows whether the words cost kept sentences on real answers.
