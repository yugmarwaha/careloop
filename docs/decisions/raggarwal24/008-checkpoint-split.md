# 008: Split the work into owned checkpoints, ordered by what each needs

- **Date:** 2026-11-21 (written 2026-12-01, from the Backfill list)
- **Status:** Accepted
- **Checkpoint:** written with the first version of `docs/schedule.md` and `docs/workflow.md`

## Context
Four people had to finish twelve tasks in `requirements.md` by Nov 30, a week before the deadline. Each task touches several layers (screens, API, tables, AI, tests, documents), and splitting by layer would leave every feature waiting on three people. We also needed merge requests to be reviewed fast, without anyone deciding each time who reviews what.

## Decision
- **Each teammate owns one slice of the app through every layer**: Samarth access, retrieval and safety; Yug documents and extraction; Devansh patients and conflicts; Rishabh review and summary. Each task is split into checkpoints small enough for about a day.
- **A checkpoint ID says who, which task and which step**: `RT7CP3` is Rishabh's third checkpoint in T7. Numbers count per teammate per task, so IDs never collide and a merge request title says which checkpoints it completes.
- **`workflow.md` orders the checkpoints by a Needs column**, not by date. A checkpoint starts when what it needs is on `main`, or is your own work on the branch you start from. `schedule.md` holds the dates and the full description, and its Done marks change in the checkpoint's own merge request.
- **One branch per group of your own checkpoints** that need nothing from anyone else, named after the first, with one merge request.
- **The reviewer comes from a fixed rotation**: from Nov 21 to Nov 25, S to Y, Y to D, D to R and R to S; from Nov 26 it runs the other way, so everyone reviews two teammates' code. Each review is due within 48 hours (the `T1CP2` checkpoints).

## Rejected
- **Splitting by layer (one person on the frontend, one on the backend).** Every feature would need two or three people to land, and the frontend person would wait on every endpoint.
- **A task board (GitLab issues or a Kanban tool) instead of files.** The order and the owners would live outside the repository, where a new Claude Code session cannot read them. The files are the plan a session starts from.
- **Ordering by date alone.** Dates slip; a Needs column says what can start now whatever the date.
- **Choosing a reviewer per merge request.** It costs a decision every time and spreads reviews unevenly; the rotation also means each person learns two other slices.

## Consequences
A late checkpoint delays only the rows that need it, and the Needs column shows which. The Done marks lag when a merge request forgets to change them, so a tick can be missing for merged work (fixed for Rishabh's rows on 2026-12-01). The schedule ended on Nov 30; work after that (the T9 to T11 rows, the expo rehearsal on Dec 10) keeps the same IDs.
