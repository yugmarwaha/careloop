# 007: The citation check reads numbers in words, and the model gets whole numbers bare

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** RT7CP3

## Context
The first run of the summary cases against Gemini (`docs/evaluation.md`) passed every case, but one summary wrote "seventy-five milligrams" for 75 mg. The citation check (`003`) compared digits only, so a number in words was never checked: a made-up dose in words would have passed. Asking for digits then showed a second problem: the facts reach the model as JSON, where 75 is `75.0`, and the model wrote "75.0 mg", a trailing zero that the Joint Commission's "Do Not Use" list bans because it can be misread as ten times the dose.

## Decision
- `check_sentence` reads numbers written as words in a sentence, from "zero" to the thousands ("seventy-five", "one hundred and twenty"), and drops the sentence when no cited fact gives them.
- A fact's own words give numbers too, and in a fact "once", "twice" and "thrice" count as 1, 2 and 3, so "two times a day" matches "twice daily". In a sentence they do not count, so "once daily" for a fact that says "daily" is kept.
- The prompt asks for every number in digits, as the facts give it, and its version is now `summary-v2`.
- `_facts_block` sends a whole number without its `.0`, so the model copies "75 mg".

## Rejected
- **The prompt alone.** A model may still write words; the check must not depend on it obeying.
- **Converting words to digits in the sentence shown.** It would change the model's text behind the clinician's back; dropping it keeps what is shown traceable.
- **Counting "once" and "twice" in sentences too.** Paraphrasing "daily" as "once daily" is common and harmless, and would drop correct sentences.
- **Formatting numbers in the screen instead.** The model writes the number into its sentence; only the data it is given decides what it copies.

## Consequences
A count written in words ("three medications") is now dropped like one in digits; the evaluation's `sum02` watches for it. Ordinals and fractions in words ("half a tablet") are still not read. Any other prompt that hands numbers to the model should send them the same way.
