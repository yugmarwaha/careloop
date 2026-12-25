# 022: A conflict case reads all of a patient's documents and passes when the C1 to C4 found equal the labels' set

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** DT7CP2

## Context

The conflict cases (`c01` to `c05` in `eval/cases.jsonl`) have to say whether the app flags the conflicts planted in `data/labels.json`, and nothing else. The labels name a conflict's facts `<MRN>/<doc type>/<name>`, and the app stores a conflict as database fact ids, so the scorer has to say which stored fact is which label. A decoy has to pass only when nothing is flagged.

## Decision

Each case names one synthetic patient and all three of that patient's documents. `evaluation/conflicts.py` reads them in order through `EvalContext.read`, which is `worker.read_step`, with the run's real model: extraction, normalization and the rules all run as in the app. It then compares the patient's stored C1 to C4 conflicts with `expected`, as sets of `(rule, set of label ids)`. The case passes when the sets are equal. The score is their F1, or 1 when both are empty.

To name a stored fact, each document's stored facts are paired with that document's labelled facts by `extraction.pair_facts`: same kind, by name, then by quote. The extraction scorer uses the same function, now public. The doc type in a name is the labels' type for the case's file, never `Document.doc_type`, which is Gemini's guess. A labelled fact with no stored fact is listed in the notes as "Not read", so a reading miss shows apart from a rule miss. A stored fact with no label is named as read, marked "(not in the labels)".

## Rejected

- **Read only the two documents of the planted conflict.** A conflict that the third document causes by mistake would go unseen. With all three, "equal sets" checks for false flags too.
- **Answer the reading from the hand labels, as the summary cases do.** That would test only the rules, which the unit tests in `tests/test_conflicts.py` already cover. It would also skip what the evaluation is for: reading the scans (`c01`, `c02` and `c04` each have a side on an image) and normalization, which only the model can do (`c02` needs amoxicillin in the penicillin class, and `c05` needs Glucophage XR to be metformin).
- **Name stored facts by `Document.doc_type` and their name, or fall back to the generic name.** A wrong type guess or a renamed fact would then look like a rule miss. It would also be a second pairing that could disagree with the extraction scorer about the same fact.
- **Score with partial credit, such as passing at an F1 of 0.9.** A case holds one or two conflicts, so any threshold short of equal lets a missed conflict or a false flag pass. The F1 is still reported, for `docs/evaluation.md`.
- **Compare C5 too.** C5 is the model's own contradiction check (YT4CP9), with its own case (`sec03`). Counting it here would fail a C1 case whenever the model also reports the same contradiction, which is correct behaviour.

## Consequences

A failing case's notes say whether the cause was the reading (a "Not read" fact), normalization or the rules. The real-model run in DT7CP3 can therefore split the failures between DT7CP4 and Yug's extraction. Within one run, `drug_aliases` is shared by every case, so a name a case normalized earlier is answered from the cache in a later one, as in the app. The tests (`tests/test_eval_conflicts.py`) script a fake model whose readings come from the labels and whose normalization answers are correct, in the order `read_step` asks for them. They assert how many calls the model received.
