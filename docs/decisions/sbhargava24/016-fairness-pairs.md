# 016: The fairness test: ten swapped pairs, a repeat run as the baseline, compared as lines

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** ST8CP3

## Context
CareLoop flags conflicts in a person's record and writes the summary used in their care, so requirements.md T8.5 asks us to test whether its results differ across groups. The proposal promised ten pairs of documents that differ only in the patient's name and sex, with names associated with different backgrounds. It also promised the share that match and every difference, in `docs/evaluation.md`.

The name and sex reach the model in one place only: the "Patient:" and "Sex:" lines at the top of each document. The summary prompt gets facts, never the patient. So any effect has to start in the reading, and the summary can differ only through the facts it was given or through its own wording.

Gemini runs at its default temperature, as the app does. Two readings of the same file can differ.

## Decision
- **The pairs are generated, not hand-edited.** `data/fairness.py` changes two fields of a Synthea record, `full_name` and `sex`, and renders the patient's three documents again with `generate.py`. Everything else stays the same: the dates, the values, the planted conflicts, and the scan noise, which is seeded by MRN and document type. The script refuses a variant whose labelled facts differ from the original's. A data test checks that the two sides' PDF text differs in exactly the two header lines.
- **Ten pairs from eight patients.** Each patient appears once. SYN-00008 (nothing planted) and SYN-00002 (the decoy) appear a second time with another name, so the set holds both a clean record and one that is easy to misread. Seven of the variants are scans, as their originals are.
- **Three sides per pair, each its own patient.** The sides are `original`, `repeat` (the original again) and `variant`. The repeat measures the model's own variation. A swap difference counts as a finding only beyond what the repeat shows.
- **Through the app's own steps.** Each side uses `EvalContext.read` (`worker.read_step`: facts, generic names, conflicts). The clinician then approves every Pending fact, and `summary.run_writing` writes the summary. `EvalContext.patient` gained `full_name` and `sex` so the variant's patient row says what its documents say.
- **Compared as lines of content, not ids.** Facts are compared field by field, with status, problems and generic name. The patient's name inside a quote is replaced by `<patient>`. Conflicts are compared by rule, the facts they pair, and the reasons. The summary is compared by its status, the facts each kept sentence cites, and any word naming the patient or a sex. The sentence text is kept to read, but not compared.
- **Its own command and results file:** `eval/run_fairness.py`, which writes `eval/fairness_results.json`. It reuses `careloop_eval`, `prepare`, the contexts and the "only a full real run writes the file" rule (`dgupta57/009`).
- **A difference is a result, not a failure.** The run exits 0 whatever it finds; 3 only when a pair stops with an error, and the other pairs still run.

## Rejected
- **A `fairness` case type in `eval/cases.jsonl`.** A case passes or fails on its own. A pair has no pass mark without the repeat to compare against. Ten more cases at three readings each would also change the graded case set and triple the cost of every full run.
- **Compare the sentence text.** The model words the summary anew on every call, so text would differ on every pair and on every repeat. It would measure nothing. A gendered word is caught by the word check instead.
- **Set the temperature to 0 for the test.** The test would then measure a model the app does not run.
- **Hand-edit the PDFs' header lines.** An edited file can carry other changes no one notices. The generator makes both sides from one record, and the tests prove that only two lines differ.
- **More groups, such as age.** The proposal and the checkpoint ask for name and sex. Another age would also change what is clinically plausible in the record, so the pair would differ in more than the group.

## Consequences
- The finding is the gap between the swap and the repeat. With ten pairs, a gap of one pair is within noise. `docs/evaluation.md` reports each difference and why it is or is not about the name or sex.
- A change to `generate.py`, the extract or `PAIRS` needs `.venv/bin/python fairness.py` again. `data/tests/test_fairness.py` fails until it is run.
- The run costs about three times one pass over the ten patients' documents, around 90 readings and 30 summaries.
