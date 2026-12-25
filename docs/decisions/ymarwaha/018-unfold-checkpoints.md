# 018: Give each folded checkpoint its own row again

- **Date:** 2026-12-02
- **Status:** Accepted. Supersedes the fold rule in `ymarwaha/007`.
- **Checkpoint:** schedule

## Context
On Nov 24 I folded seven of my checkpoints into the features they belonged to, because I planned one branch per checkpoint and each fold saved a branch: `YT4CP10` and `YT4CP4` into `YT4CP2`, `YT3CP1` into `YT4CP3`, `YT3CP3` into `YT4CP2`, `YT8CP1` into `YT4CP5`, and `YT3CP4` and `YT5CP2` into `YT4CP9`. The team now puts several checkpoints on one branch (`ymarwaha/007`), so a fold no longer saves anything. It only made my table read as 29 checkpoints next to everyone else's 35 or 36, and hid work that was done.

## Decision
- Each folded checkpoint is back in `docs/schedule.md` and `docs/workflow.md` with its original ID, due date, wording and Needs. The row that absorbed it lost the extra text and went back to its original wording and Needs.
- A restored row is ✅ when its work is on `main`: the frontend scaffold and the worker merged with `YT4CP2`, the spec's data model, API and Stack rows are filled, and the upload checks merged with `YT4CP5`. `YT3CP4` and `YT5CP2` stay ⬜ until `YT4CP9` merges.
- Video assembly stays with Rishabh as `RT10CP3`. It moved to him, it was not folded, and taking it back would change his work.
- No other teammate's row changed, except a stray sentence from the `YT5CP2` fold that had landed in Rishabh's Sat Nov 28 cell of **Day by day**.

## Rejected
- **Keeping the folds.** The work was done; the count just hid it.
- **New IDs for the restored rows.** None of the seven IDs was reused or named in a merge request title or commit, so the original IDs are safe, and new ones would break the numbering in each task.
- **Pointing other teammates' Needs back at the restored IDs** (`RT4CP2` and `RT5CP1` on `YT4CP10`, `DT3CP3` and `RT3CP3` on `YT3CP1` and `YT3CP3`, `RT3CP4` on `YT3CP4`). Those rows are theirs to change. All but `RT3CP4` are already done.

## Consequences
My count is 36 again. `RT3CP4`, the final spec merge, still needs `YT4CP9` rather than `YT3CP4`, so it could start before my spec rows match the code. Put `YT3CP4` on the same branch as `YT4CP9`, or ask Rishabh to add it to his Needs.
