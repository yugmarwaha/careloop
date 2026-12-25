# 033: The patient list in Spanish, with a sentence function per language

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** None (the first screen to move after `032`)

## Context
Record `032` moved the app shell to `messages.ts` and left every screen in English. The patient list is the first screen to move. It has more than labels: a sentence under the heading built from four counts ("4 facts to review and 2 possible conflicts are open. 1 document could not be read."), a foot that names the sort ("2 patients, sorted by name, A to Z."), count pills ("2 open") and a Failed link whose name for screen readers is a whole sentence. Its words also come through shared helpers (`workCounts`, the summary labels, `ageAndSex`) that the patient banner and the workspace tabs use too.

## Decision
- **A sentence is a function in each language, not a template with slots.** `openWork`, `sortedBy`, `failedFor`, `added` and `age` take the counts or names and return the sentence. Spanish orders and agrees its words differently ("Quedan 4 datos por revisar y 2 posibles conflictos abiertos", "1 documento fallido de …"), so each language writes its own grammar in plain code, and a small `plural(count, one, many)` covers the agreement both need.
- **Shared helpers take the words as a parameter.** `workCounts(patient, text)`, `summaryLabel(state, text)`, `ageAndSex(patient, text)` and `patientDetails(patient, text)` stay pure functions; the component passes `useText()`. A helper that called the hook itself could not run outside a component, and its tests would need the provider.
- **The count kinds have one name each.** `WorkKind` (`facts`, `conflicts`, `failed`) keys `text.work` (the column's term and the unit after the number) and the list's columns (`PatientColumn`), so a column, its pill and its sort words cannot drift apart. `SUMMARY_LABELS` became `summaryLabel`, whose tone stays in `patientWork.ts` and whose words come from `text.summary`.
- **The Failed link's name is one sentence in each language.** The short words on screen ("1 failed", "1 fallido") are `aria-hidden`, and a visually hidden span holds the whole name. The English version had appended a hidden " document for Daniel Reyes" to the visible words, which only works where the noun follows the count.
- **The shared words every screen will need moved too**: **Try again** (in `StateMessage`), the "(required)" marker (in `Field`), **Cancel**, "Not known", the sex names and the summary states.

## Rejected
- **Templates with placeholders (`'{facts} facts to review'`).** Plurals and word order still need code per language, so a template only moves that code somewhere harder to read and type-check.
- **Keeping the hidden suffix and translating only the suffix.** It reads "1 fallido documento de …" in Spanish, which is wrong.
- **Translating the server's messages** ("The MRN SYN-00500 is already in use."). They come from the backend in English; translating them in the client would mean matching on their text. They stay as sent until the API sends a code with each.
- **Moving the whole workspace in the same change.** The banner's age, sex, counts and summary status move with the list, because they share helpers. The banner's own labels ("Born", "Summary", "To do") and the tabs follow with their screens, to keep this review to one screen.

## Consequences
In Spanish the list, its form, its empty, loading and error states, and the browser title ("Mis pacientes – CareLoop") read in Spanish; patient names, MRNs and the server's messages stay as written. The workspace shows Spanish ages, sexes and counts beside English labels until it moves. A date field's "mm/dd/yyyy" follows the browser's own language, not ours. A test of a Spanish screen sets `careloop.language` to `es` before it renders, as the `in Spanish` block in `PatientListPage.test.tsx` does.
