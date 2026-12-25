# 007: A case's `type` picks its evaluator, and an unknown type stops the run at load

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT7CP1

## Context

Four teammates write scorers for four kinds of case: extraction (YT7CP2), conflicts (DT7CP2), summary (RT7CP2), and validation and security (ST7CP2). Each kind runs the pipeline differently. A runner that knew every kind would be edited by all four and would conflict in every merge. A full run against Gemini takes minutes and costs money, so a case that cannot be scored should be found before the first model call, not at the end.

## Decision

Each case carries a `type`, as Yug's extraction cases already do (`ymarwaha/014`). The runner looks up the evaluator for that type and knows nothing else about it. `load_cases(path, types)` refuses any case whose type has no evaluator, along with every other bad line, before anything runs. `Case` refuses unknown fields, so a misspelt `critera` is reported instead of ignored.

## Rejected

- **Run what can be run, and mark a case with no evaluator as failed.** The run still costs a model call per scorable case, and a typo in `type` looks like a model failure in `results.json`.
- **Dispatch on the case id's prefix (`ext`, `c`, `sum`).** That hides meaning in a naming rule, and Yug's cases already use `type`.
- **Allow unknown fields.** Teammates add fields as they need them, but a misspelt required field would then pass silently.

## Consequences

Until a type's evaluator is registered, the runner refuses every case of that type, so cases merged before their scorer make the run stop with a clear message. A new field in a case is a one-line change to `Case`.
