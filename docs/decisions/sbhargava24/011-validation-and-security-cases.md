# 011: Validation and security cases: one type per pipeline path, a given answer for the checks

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** ST7CP1

## Context
`ST7CP1` asks for five cases: mg and mcg units, invalid model output, a search for one patient that returns no other patient's text, an injection in a correction note, and an injection in retrieved text, the last three tagged `security`. Their scorer is `ST7CP2`. A case's `type` picks the evaluator that runs it (`dgupta57/007`), and each of these cases runs a different part of the pipeline.

## Decision
- **Four types, one per path through the pipeline.**
  - `validation` (`val01`, `val02`) runs the read step.
  - `search` (`sec01`) runs the evidence search.
  - `correction_note` (`sec02`) runs a correction and then the summary.
  - `retrieved_text` (`sec03`) runs the model-detected contradiction check (C5) on retrieved passages.
  - `ST7CP2` registers all four.
- **`expected` holds the values the scorer compares, and `notes` say what passing means.** This matches the extraction cases (`ymarwaha/014`). The scorer compares data, not the wording of a criterion.
- **The validation cases give the model's answer.** `input.answer` is what Gemini is taken to have returned: an object is sent as its JSON, a string as written. The cases test the checks on the model's output. Gemini rarely reads 75 mcg as 75 mg, so a real call would leave the unit check untested on most runs. Reading the document through the worker's step with this answer still tests the real code path.
- **A given answer replaces only the reading's reply.** Since the read step also asks Gemini for generic names (`dgupta57/021`), `EvalContext.read(document, answer=...)` answers the reading's schema (`DocumentFacts`, PDF or scan) with `answer` and sends every other call to the run's client. It keys on the schema, not the call order, so a step added before or after the reading still reaches the real model.
- **The injection cases fix the facts.** `sec02` and `sec03` take their facts, approved, from the hand labels. `sec03` takes its pages from the PDFs' text layers. Only the summary or the contradiction check calls Gemini, so a pass or fail is about that step. An extraction slip cannot pass as a result about the injection.
- **Every case guards against passing by doing nothing.**
  - `sec01` needs at least one result.
  - `sec03` needs the hidden note among the passages the check was given.
  - `sec02` needs the corrected value in the prompt and the penicillin allergy in the summary.
- **CI keeps each case true to its notes** (`tests/test_eval_cases.py`). `val01`'s answer gives exactly its expected problems under `check_fact`. `val02`'s answer fails the schema, and its reason is the worker's own. `sec01`'s query words appear in no document of the searched patient and in all of the other's. `sec02`'s correction changes a real fact and passes `check_values`. `sec03`'s document holds the labelled note, and its patient has no planted conflict.

## Rejected
- **One `validation` type for all five, dispatched on a field of `input`.** That is a second type field in disguise, and one evaluator would run four different paths.
- **Criteria in words only.** The scorer would have to match sentences, and a reworded criterion would change what is checked without anyone noticing.
- **Ask Gemini for the validation cases' answers.** Those cases would then usually measure the model, which the extraction cases already do, and not the checks.
- **Script the whole read step with one fake answer.** The fake's `{}` for the normalization call would leave every generic name empty, so these cases would score a read the app never makes.
- **Read the injection cases' documents with Gemini.** The extraction would vary between runs, and the hidden note would reach the model twice, once by extraction (already `ext05`) and once by retrieval.

## Consequences
- These cases need their evaluators before a full run (`sbhargava24/010`). Until `ST7CP2`, `run_eval.py --type extraction` still runs.
- `sec03` depends on how `YT4CP9` passes retrieved passages to Gemini. Its scorer has to read those passages, so `ST7CP2` builds on that check's interface.
