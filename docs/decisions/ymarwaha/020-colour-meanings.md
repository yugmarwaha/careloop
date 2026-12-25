# 020: One meaning per hue, with C1 to C3 as the only red

- **Date:** 2026-12-02
- **Status:** Accepted
- **Checkpoint:** UX redesign, step 1 (`docs/ux-redesign.md`)

## Context

Today green marks both a document the model finished and a fact a person approved, and red marks Unverified facts, Failed documents, every open conflict count and four of five conflict rules. A missing unit looks as urgent as a penicillin allergy conflict, and the model's output looks the same as a clinician's decision. The design goal is that a glance tells AI output from human decisions and real risk from routine.

## Decision

- **One meaning per hue.** Violet (`--color-ai-*`): the model wrote this and nobody confirmed it. Green (`--color-human-*`): a named person confirmed it. Amber (`--color-caution-*`): look before you trust. Red (`--color-risk-*`): a patient could be harmed. Blue (`--color-system-*`): navigation and system activity. Grey (`--color-neutral-*`): decided or inert.
- **Red is only for C1, C2 and C3.** A dose, frequency or route that differs, an allergy against a medication, and a stopped drug listed as active can each harm a patient. C1 is red because a tenfold dose error harms as surely as an allergy conflict.
- **C5 is amber.** The model, not a rule, found it, so it asks for a look and does not claim harm. C4 (missing information) is grey.
- **Document Done is grey and Failed is amber.** Reading is not confirming, so Done is not green. The file is saved and Retry works, so Failed is not red.
- **Every state also has a glyph and a word.** Colour never carries meaning alone (WCAG 1.4.1).
- **Each tone is a text, bg and border set**, and every pair is in `tokens.test.ts` (4.5:1 for text, 3:1 for borders on white).
- **Old names stay until step 14.** `--color-ok-*`, `warn`, `bad` and `info` keep their old values, so no screen changes in step 1. The new blue set is `--color-system-*` because `--color-info-*` is taken. Step 2 moves screens to the new sets.

## Rejected

- **Keeping green for both "Done" and "Approved".** It is the confusion we are fixing: a clinician could read a model's finished read as a person's confirmation.
- **Red for every problem, with a label to tell them apart.** Red everywhere is how a missing unit came to look like an allergy conflict. A label is read after the colour has already said "urgent".
- **A separate fifth tier for "high risk" beside red.** Two reds would break one meaning per hue and need a second colour test row for no gain.
- **Red for C5 too.** A model's guess would then look as certain as a rule's finding, and C5 would crowd out the conflicts that are certain.
- **Red for Failed documents.** The patient is not at risk from a failed read, and a red Failed hides the real red.
- **Colour only, with no glyph.** Fails WCAG 1.4.1 and reads badly in print and for colour-blind users.
- **Renaming the old tokens now, or pointing them at the new values.** It would change screens in a step that promises no visible change, and the diff would touch every page other work is editing.
