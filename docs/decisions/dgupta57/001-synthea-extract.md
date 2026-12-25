# 001: Commit a trimmed Synthea extract of eight hand-picked patients

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT4CP1

## Context

The synthetic documents need patients with realistic medications, allergies, disorders and labs, and the schedule names Synthea as the source. Synthea is a 197 MB Java program, and its FHIR bundles are about 6 MB per patient. A fresh clone must be able to rebuild the documents, and the planted conflicts each need a patient whose record supports them, such as a real penicillin allergy for C2.

## Decision

`data/extract_synthea.py` reads one Synthea run (fixed seeds and reference date, recorded in `data/README.md`) and writes a trimmed JSON record for each of eight patients chosen by hand, in `data/synthea/`. The extract is committed, 32 KB in all. It keeps names without Synthea's digits, birth date, sex, active single-ingredient medications (one per generic name), active allergies and disorders, and the newest value of ten labs. It drops addresses, identifiers, organizations and practitioners.

## Rejected

- **Commit the raw bundles.** About 50 MB for eight patients, almost all of it encounters and claims that no document shows.
- **Run Synthea when the documents are built, or in CI.** It needs Java and the jar in every environment, and a Synthea update could change the patients under the hand labels.
- **Write the patients by hand.** There would be no FHIR ground truth, and the proposal names Synthea as the data source.
- **Have Gemini write the patients or documents.** The ground truth for the evaluation would come from the model being evaluated.
- **Choose patients by a filter instead of by hand.** No simple filter guarantees what each planted conflict needs. In this run only one patient has a penicillin allergy, and only two take metformin.
- **Keep organization and practitioner names.** Synthea uses real hospitals and clinics, and the documents must not imitate a real organization.

## Consequences

The document generator reads only `data/synthea/`, so it needs no Java. Changing which patients or fields are kept means running Synthea again with the recorded command, then the extract script. Combination products, such as hydrocodone with acetaminophen and premixed insulin, are left out, so no document shows a two-ingredient drug. Synthea's values stay as generated, so some are clinically odd. That is fine for testing extraction and conflicts, but not for anything that judges medical sense.
