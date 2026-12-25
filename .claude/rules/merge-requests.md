Write a merge request the way an engineer writes one by hand for teammates who already know the project: a short note, plain text, quick to read in review.

The title starts with every checkpoint ID the branch completes (`docs/schedule.md`), then a few plain words on what it adds: `YT4CP7, YT4CP8: Documents and Timeline tabs`.

The description is one sentence on what the merge request does, then these sections as plain labels with a dash list under each. Leave out a section with nothing in it.

```
Changes:
- New patient workspace at /patients/:id. Each tab is its own child route.
- Documents tab (mockup 3). Polls every 2s while anything is queued or reading.

Refactoring:
- Moved the accepted-facts query into fact_review so summary and timeline share it.

Testing:
- Backend 357 passed, frontend 95 passed, lint and type checks clean.
- Ran the stack locally and tried both tabs by hand as the seeded nurse.

Notes:
- @dgupta57 the heading needs GET /patients/{id}; left a TODO(DT4CP3).
```

- Each line says what changed and why a reviewer cares. The diff shows the how.
- Name files, functions, routes and endpoints as they are in the code.
- Testing says what you ran and what you checked by hand, with the results.
- Notes holds what a reviewer must know or do: a follow-up, a known gap, or a teammate who has to act. Mention a teammate with `@netid` only when they have to act.
- Use plain lines only: no bold, no headings, no tables, no emoji.
