# 021: The expo answers live in one shared `docs/expo.md`, and each cites its source

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** `ST11CP1`

## Context
At the expo, any member may be asked about any part of the project (guidelines.md, "During the expo blocks"). Four checkpoints produce expo material: the demo plan (`RT11CP1`), the demo inputs (`DT11CP1`), the backup plan (`YT11CP1`) and the answers on security, fairness and evaluation (`ST11CP1`). The answers repeat numbers that already live in `docs/evaluation.md`, `docs/threat-model.md` and `docs/spec.md`, and those documents still change until Dec 8.

## Decision
One file, `docs/expo.md`, with a section per checkpoint and its owner, in the same pattern as `evaluation.md` and `threat-model.md`. Samarth's section gives each answer in a few sentences to say aloud, then a "Show:" line naming the file, function, threat or screen to point at. Each number in an answer is copied from one of the three documents above, never measured anew, and the section says to change the answer when its source changes. Scores not measured yet (extraction and conflicts, from `DT7CP5`) are named as missing rather than guessed.

## Rejected
- **One file per member.** Every member must answer for the whole project, so four files would mean four places to read before the expo, and the demo plan and the answers refer to each other.
- **Answers inside `evaluation.md` and `threat-model.md`.** Those are graded documents with their own structure; questions and spoken answers would bury what each is for, and the security answers draw on both.
- **Answers with no sources.** Shorter, but an evaluator who asks "show me" would wait while we search, and a number copied without its source goes stale unnoticed.

## Consequences
The answers stay short and checkable, and a teammate can rehearse from one page. The cost is duplication: when a score or a threat changes, the answer must change with it. The "Show:" line makes each copy easy to find. The other three sections are placeholders until their owners fill them; an owner who wants their part elsewhere moves the heading and links it from here.
