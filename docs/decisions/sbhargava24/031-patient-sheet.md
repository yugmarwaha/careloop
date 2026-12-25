# 031: A patient sheet the clinician checks and prints

- **Date:** 2026-12-05
- **Status:** Superseded by `raggarwal24/015` (a patient portal)
- **Checkpoint:** None yet (the plan's tasks get checkpoint IDs in `docs/schedule.md` once they have owners)

## Context
Every CareLoop screen is for clinic staff. The summary (`backend/app/summary.py`) is written for a clinician: clinical names, citation chips, and **Copy to clinic note** and **Print** for the chart (proposal, "Problem and user"). Nothing is written for the patient to read. The team asked for a patient-facing version.

A patient reads differently from a clinician. They need plain words, short sentences, the medicine names that are on their bottles, and nothing that sounds like advice. They also cannot judge whether a sentence is right, so a mistake reaches them unchecked unless a person checks it first. The summary's guardrails already cover part of this. Gemini gets only approved and corrected facts, in an `untrusted` block. `validation.check_sentence` drops any sentence that cites no approved fact, states a number no cited fact gives, fails to name a fact it cites, or names something in the record it does not cite. Those rules hold for a patient too. What is missing is a check for plain language, a check for advice, a person who signs the sheet off, and a stop while two documents still disagree.

The final submission is due Tue Dec 8. The handout's timeline says to stop adding features after Dec 1, so this must fit in about two days and reuse what exists.

## Decision
- **One printed sheet, not a portal.** The clinician makes a **patient sheet** in a new **Patient sheet** tab and prints it at the visit. Patients never sign in. "Patient sheet" is the one name for this in code, API, screens and docs.
- **The lists come from code, the overview from Gemini.** The sheet's four lists (medicines, allergies, health conditions, test results) are built from the accepted facts by code, with no model call: each medicine's name, dose and unit as written, how often in plain words ("2 times a day" from `parse_frequency`) and how it is taken ("by mouth" from `parse_route`). Above them, Gemini writes a short overview in plain words. Each of its sentences passes `check_sentence`, as a clinician summary sentence does, and then `check_plain_sentence`: at most 20 words, a reading grade of 8 or lower with names and numbers left out, and no advice phrase ("you should", "do not", "stop taking"). A sentence that fails is dropped, never shown, and kept for the evaluation.
- **Same tables and the same writer as the summary.** A patient sheet is a row in `summaries` with `audience = 'patient'`. The worker job, the Generating, Ready and Failed states, the lost-job handling, `facts_hash` and the out-of-date reasons are shared. Only the prompt and the extra check depend on the audience. Every clinician-summary path filters `audience = 'clinician'`, and the one-Generating index becomes one per patient and audience.
- **A clinician approves it before it can be printed.** `POST .../patient-sheets/{id}/approval` records who approved it and when, with a `patient_sheet.approved` audit entry. The server refuses approval while any of the patient's conflicts is open, when the sheet is out of date, or when it is not Ready, and says why in `approval_blockers`. **Print** shows only for an approved sheet that is still current. A later review or upload makes it out of date, and printing stops until a new sheet is approved.
- **Fixed words where the model must not choose them.** The heading, the empty-list sentences ("Your records do not list any allergies." is never written; the sheet says "No allergies are listed in the records the clinic received."), and the closing note ("This sheet lists what your records say. It is not medical advice. Do not change or stop a medicine without talking to your clinician. If something here looks wrong, tell the clinic.") are fixed text in the frontend.
- **Evaluated like the summary.** A `patient_sheet` case type reuses the summary evaluator's reading and review steps, then checks the kept sentences, the reading grade, advice phrases, the lists, and that an open conflict blocks approval.

## Rejected
- **A patient portal with its own sign-in.** It adds a role, accounts for patients, password resets, and a way for anyone with a patient's password to read the record. The threat model and access tests would have to grow by a third, and none of it fits by Dec 8. A sheet handed over by the clinician needs none of it.
- **Printing the clinician summary for the patient.** It uses clinical words and citation chips, and nobody checked it for a reader who cannot judge it.
- **Lists only, with no AI.** Safe, but it is a report, not the plain-language explanation that was asked for. The lists are code anyway; the overview is the part the model adds.
- **Letting the model write the lists.** A list is where a wrong dose matters most, and code copies the fact exactly. The model would only add risk there.
- **Separate `patient_sheets` tables and a second writer.** They would copy the summary's states, lost-job handling and out-of-date logic, so a fix to one would miss the other.
- **Approval with open conflicts, showing both values.** A patient told two different doses cannot tell which one to take. The clinician resolves the conflict first, and the sheet states one.
- **A Spanish sheet now.** `check_sentence` and the reading-grade check read English. A translated sentence needs its own check, such as translating it back and comparing the facts it names, which is more than two days of work. It is the first follow-up once the English sheet works.
- **Nurses approving.** Approving says the sheet is clinically right, which is a clinician's call, like approving a fact. A nurse may view and print an approved sheet.

## Consequences
- The summary module gains an audience, so a teammate changing the summary must keep both audiences working. Its tests gain cases that the clinician tab, `summary_status` and the patient list never show a patient sheet.
- The threat model gains entries for a sheet that gives advice, a sheet printed for the wrong patient, and an injection through a fact's free-text field. The spec gains the table columns, three endpoints, a screen and a guardrail.
- Synthetic data only, as everywhere: the sheet shows the synthetic patient's name and date of birth and nothing else that identifies them.
