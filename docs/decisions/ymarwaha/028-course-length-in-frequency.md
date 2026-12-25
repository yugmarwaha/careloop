# 028: A frequency is read without the course length after it

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** YT7CP3

## Context
SYN-00003's prescription says "take by mouth three times daily for 10 days". Gemini sometimes gives the frequency as "three times daily" and sometimes as "three times daily for 10 days". `parse_frequency` did not know the second form and returned None, so `times_per_day` stayed empty and rule C1 skipped the frequency for that medication without saying so.

## Decision
`parse_frequency` drops a course length at the end ("for 10 days", "for two weeks") before it looks the frequency up. The text Gemini wrote is still stored and shown. A test checks that every frequency in the labels and in Gemini's recorded answers is understood or is "as needed".

## Rejected
- **Tell Gemini to leave the course length out.** A new prompt version means recording all 24 documents again, and the model could still do it. The parser handles it every time.
- **A `duration` field on the fact.** No rule uses it, and the quote already shows it to the clinician.
- **Match any known frequency at the start of the text.** "Once daily as needed" would become once a day, which is not what it says.
- **Let the extraction scorer accept both forms.** The label is the better answer, so the scorer still counts the longer one as a wrong field.

## Consequences
- Facts already stored keep their empty `times_per_day` until they are corrected. C1 parses the text itself, so it sees the new meaning the next time it runs.
- Other endings, such as "until finished", are still not understood and compare as unknown.
