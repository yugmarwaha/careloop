# specs

What CareLoop does now, one file per area. Read only the file for the area you work in. Why it is that way is in [`../decisions/`](../decisions/README.md).

| File | What it covers |
|---|---|
| [`access.md`](access.md) | Sign-in, roles, patient access, admin, accounts and the audit log. |
| [`patients.md`](patients.md) | The worklist, adding a patient, and the chart's header and tabs. |
| [`documents.md`](documents.md) | Uploading, background reading, extraction and failures. |
| [`facts.md`](facts.md) | Reviewing extracted facts, and the timeline of accepted ones. |
| [`search.md`](search.md) | Evidence search: passages, embeddings and patient scoping. |
| [`conflicts.md`](conflicts.md) | Drug names, rules C1 to C5, and resolving a conflict. |
| [`summary.md`](summary.md) | The cited clinician summary. |
| [`patient-portal.md`](patient-portal.md) | The patient's own pages, concerns, hidden documents and the patient overview. |
| [`ai-safety.md`](ai-safety.md) | Rules for every model call, prompt-injection guards, and human control. |
| [`architecture.md`](architecture.md) | The stack and what every screen shares. |

A name such as `ymarwaha/019` is a decision record, `../decisions/ymarwaha/019-*.md`.

## Spec or decision?

| | Spec | Decision |
|---|---|---|
| Answers | What should it do, and when is it done? | Why this way, and what did we reject? |
| Write one when | A feature is new or its behavior changes | The choice is hard to reverse, shapes several areas, affects security, privacy or clinical safety, or someone is likely to suggest the rejected option again |
| Afterwards | Edit it with every change, so it stays true | Leave it, and write a new one that supersedes it |

Most work needs only a spec. A layout, a label or a color goes in the spec or nowhere, not in a decision.

## Write a spec

1. Look for the area above. Extend its file if the feature belongs there, or add `<feature>.md` and a row to the table.
2. Write it before the code, and agree on it with the user.
3. Update it in the same commit as the code, so it says what was built.

```markdown
# Feature name

One sentence: what it is for, and for whom.

## Behavior
What each role sees and can do. Include empty, loading and failure states.

## Data and API
Tables, fields and endpoints that are new or changed. Leave out if none.

## Done when
| Feature | Done when |
|---|---|
| Name | A statement someone can test. |

## Not included
What this leaves out on purpose.
```
