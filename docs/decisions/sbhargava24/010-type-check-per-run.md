# 010: A case needs an evaluator only when the run includes it

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** ST7CP1

## Context
`load_cases` refused every case whose `type` had no evaluator, whatever the run selected (`dgupta57/007`). The cases and their scorers are separate checkpoints: the validation and security cases (`ST7CP1`) merge before their scorer (`ST7CP2`), which waits on the evidence search (`ST4CP9`). Under the old check, merging those cases would stop every run, including `--type extraction` once its scorer is registered, until the last scorer lands.

## Decision
- **The type check applies to the cases the run includes.** `load_cases(path, types, selected)` still checks every line's fields and ids, and refuses a selected case whose type has no evaluator. A case that `--only` or `--type` leaves out is not refused for its type.
- **A full run still needs every evaluator.** With no `--only` or `--type`, every case is selected, so a full run, the only kind that writes `eval/results.json`, stops before any model call while any type lacks a scorer. That keeps the reason for `dgupta57/007`.
- **One predicate decides the selection.** `cli._chosen(only, type)` is passed to `load_cases` and also picks the cases to run, so the cases checked and the cases run cannot drift apart.

## Rejected
- **Hold the cases back until their scorer is ready.** The schedule makes them separate checkpoints, and the cases would wait days on `ST4CP9`.
- **Register a placeholder evaluator that fails each case.** A full run would then write `eval/results.json` with failures that are not results about the model, which `dgupta57/007` rejects.
- **Leave the old check.** Teammates could run only their own types by deleting other teammates' cases locally, which is easy to commit by mistake.

## Consequences
- A typo in the type of a case outside the run is found only when that case is run, or by the next full run. The full run is the one that is committed, so a typo still cannot reach `eval/results.json`.
