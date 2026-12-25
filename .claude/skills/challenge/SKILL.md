---
name: challenge
description: Re-check the change just made for false assumptions, missed cases and weak design, then fix what is real.
disable-model-invocation: true
---

Review the change you just made as a skeptic who has to run it in production. The goal is a design that is correct and easy to change next, not a longer diff.

1. **Scope.** Read the diff against the branch's base and the checkpoint it serves (`docs/schedule.md`, `docs/spec.md`).
2. **Challenge every decision.** For each choice, name what it assumes, then prove or break the assumption by reading the code and docs or by running it. Memory is not proof. Look hardest at:
   - data the shape cannot hold, such as missing, non-numeric or ambiguous input;
   - anything that lets one patient's data reach another;
   - failure paths: what the user sees, and what is stored or lost;
   - what the next checkpoint and each teammate's work will need from this;
   - a decision repeated in two places, or a comment or README the code does not keep.
3. **Report**, ranked by harm: where (`file:line`), what is wrong, the fix, and how you proved it. If nothing holds up, say so; do not invent findings.
4. **Fix** each real finding, prove the fix with a test or a run, and keep every README true. Then stop and ask before committing.
