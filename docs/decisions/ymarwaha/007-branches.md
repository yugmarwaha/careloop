# 007: Several checkpoints per branch, and branches that stack

- **Date:** 2026-11-24
- **Status:** Accepted; the fold rule is superseded by `ymarwaha/018`
- **Checkpoint:** schedule

## Context
One branch and one approval per small checkpoint meant waiting on reviews all day, and work layered across people meant waiting on each other.

## Decision
- One branch carries a group of one person's checkpoints that they can finish without waiting for anyone. Finish it, push it, open its MR, and don't come back to it.
- A new branch may start from your own unmerged branch, so you don't wait for approval. Its MR shows the earlier commits until those merge.
- Checkpoints are folded into one only when they are the same code and the fold adds no wait for a teammate. The work order in `docs/workflow.md` and the counts in `docs/schedule.md` are updated with every fold.
- Small pieces that blocked a person's branch moved to them: the frontend scaffold (from Rishabh) and the `patients` table (from Devansh). Video assembly moved to Rishabh.

## Rejected
- **One checkpoint per branch.** Too many branches and approvals for small work.
- **Folding the smoke test into Compose, and the eval cases into extraction.** Each would make six or seven teammate checkpoints wait longer.
- **Branching every new branch from `main`.** It would block each branch on the previous approval.

## Consequences
Merge order matters: a stacked MR merges after the one below it. If an earlier MR gets changes, merge them into the branches above it.
