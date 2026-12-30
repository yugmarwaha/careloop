# decisions

One file per big design decision: what we chose, what we rejected, and why. What CareLoop does now is in [`../specs/`](../specs/README.md); where a record and a spec disagree, the spec is current. Before you change an area, read the records for it, so you don't bring back an option the team already rejected. If a reason no longer holds, write a new record that supersedes the old one instead of editing it.

Each teammate has a folder named by NetID, the part of `git config user.email` before `@`. Records inside are numbered in order, `NNN-short-name.md`, so two people never take the same number.

- [`ymarwaha/`](ymarwaha/README.md): Yug
- [`sbhargava24/`](sbhargava24/README.md): Samarth
- [`dgupta57/`](dgupta57/README.md): Devansh
- [`raggarwal24/`](raggarwal24/README.md): Rishabh

[`changes-from-proposal.md`](changes-from-proposal.md) lists where the build departs from the original proposal. Some records name course documents that are now only in Git history; [`../README.md`](../README.md#removed-course-documents) says how to read them.

## When to write one

Write a record only when a choice:

- is hard or costly to reverse, such as the stack, the model provider or the data model
- shapes several areas, or affects security, privacy or clinical safety
- rejects an option someone is likely to suggest again

Track layout, labels and colors in [design reviews](../design/README.md) and current behavior in [specs](../specs/README.md). When shortening records, preserve the original choice, alternatives and rationale.

## Write a record

Add it to your own folder with your next number, and add one line for it to that folder's `README.md`, in the same commit as the change it explains. If your folder's `README.md` has a **Backfill** list, write those records first, then remove them from the list.

```markdown
# 004: Store Gemini's values and the correction side by side

- **Date:** 2026-11-24
- **Status:** Accepted   (or: Superseded by `ymarwaha/009`)
- **Checkpoint:** YT4CP3

## Context
What problem forced a choice, in two or three sentences.

## Decision
What we chose, and how it works.

## Rejected
- **The other option.** Why it lost.

## Consequences
What this makes easy, what it makes harder, and what to watch.
```

Team-wide stack choices from before these records (PostgreSQL with pgvector, Redis with RQ, Gemini on Vertex AI) were in the proposal, under **Stack and why** (`git show 2fb670f:docs/proposal.md`). The model provider has since moved to the OpenAI API (`ymarwaha/039`).
