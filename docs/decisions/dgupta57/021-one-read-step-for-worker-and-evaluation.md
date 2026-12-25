# 021: One read step, `worker.read_step`, for the worker and the evaluation; extraction stays on its own

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** DT4CP5

## Context

A document's reading now has three parts: Gemini's facts (`reading.read_document`), their generic names (`normalization.normalize_facts`) and the patient's conflicts (`conflicts.detect_conflicts`), all in the one commit that makes the document Done. The evaluation (`EvalContext.read`) and the recorder of Gemini's answers (`tests/model_responses/record.py`) both called `reading.read_document` directly, so adding the new parts only to the worker would leave the conflict cases scoring a pipeline the app does not run.

## Decision

`worker.read_step(session, document, client)` runs the three parts in order and never commits. The worker's `read_document` is `read_step` with the configured model, and `EvalContext.read` calls `read_step` with the run's client. `reading.read_document` stays extraction only. The recorder, and the summary cases that replay a fixed extraction (`evaluation/summary.py`), keep calling it.

## Rejected

- **Normalize and detect inside `reading.read_document`.** Each recording would hold two answers under two prompt versions, every extraction test would have to script a normalization answer, and a change to the class list would force a re-recording of every document.
- **Call the three parts separately in the worker and in the evaluation.** Two copies of one sequence would drift, the way the evaluation's route map had drifted from the rules' before `016` moved it.
- **Run normalization and detection as their own queued job after reading.** A document would show Done before its conflicts exist, and the conflicts screen would be wrong until the second job ran.

## Consequences

A Done document already has its generic names and conflicts, in the evaluation as in the app. A normalization failure is swallowed inside `normalize_facts`, so it leaves the document Done; any other failure in the step rolls back the facts too. A scripted fake model now receives a second call per document for its uncached names; scripts that run out answer `{}`, which normalizes nothing.
