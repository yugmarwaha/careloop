# docs

| Path | What it is |
|---|---|
| [`specs/`](specs/README.md) | What CareLoop does now, one file per area, with how to write a spec. Start here before changing a feature. |
| [`decisions/`](decisions/README.md) | Why the big choices were made and what was rejected. Read the ones for your area before you change it. |
| [`deployment.md`](deployment.md) | The Google Cloud VM, how a merge reaches it, HTTPS, and the commands that rebuild it. |
| [`threat-model.md`](threat-model.md) | How data moves through CareLoop, its trust boundaries, and each threat with how it is reduced or why it is accepted. |
| [`evaluation.md`](evaluation.md) | How the AI was scored, the scores, the failures found, and the fairness results. |
| [`accessibility.md`](accessibility.md) | The keyboard and screen-reader audit: what passes, what was fixed, and what is unchecked. |
| [`performance/`](performance/README.md) | What was measured and changed to make the pipeline and the app faster. |
| [`design/`](design/README.md) | Prototype reviews, open questions and approved designs across all three workspaces. |
| [`screenshots/`](screenshots/README.md) | The pictures in the root README, and how they were taken. |
| [`design-skills.md`](design-skills.md) | The design skills installed in this repository, and when to use each. |

## Who built what

From the original project proposal. Every member also worked across the frontend, backend, database, AI and tests for their features.

| Name | NetID | Main area |
|---|---|---|
| Samarth Bhargava | sbhargava24 | Access, retrieval and safety: backend scaffold; sign-in, roles and patient access; sign-in and admin screens; model-output validation and prompt-injection guardrails; document chunks, embeddings and patient-scoped evidence search; backend CI jobs; Workload Identity Federation and the deploy job; access-control tests; threat model and fairness test |
| Yug Marwaha | ymarwaha | Gemini model client; Docker Compose; shared `Fact` schema with the `documents` and `facts` tables; job queue and AI worker; document API and upload guardrails; document reading and extraction; patient workspace and timeline screens; model-detected contradictions (C5); smoke-test CI job; Compute Engine VM and Vertex AI access; root README; frontend scaffold; patients table |
| Devansh Gupta | dgupta57 | Patients and conflicts: Synthea synthetic data with planted conflicts; recorded model responses for CI tests; patient API and patient list screen; drug-name normalization with the `drug_aliases` cache; `conflicts` table and conflict rules C1 to C4; conflict API and conflicts screen; seeding the deployed database; evaluation script, conflict cases and scorer, evaluation runs and `docs/evaluation.md`; normalization and conflict threats; SAST and secret-detection fixes |
| Rishabh Aggarwal | raggarwal24 | Fact review, conflicts and timeline screens; review and audit APIs; summary generation and citation check; end-to-end tests; CI lint and test jobs; specification; video |

## Removed course documents

The proposal, schedule, workflow, expo notes, first redesign plan, portal build plan and mock-ups are only in Git history. Older decision records and docs still name them, and checkpoint IDs such as `RT4CP9` come from the schedule. To read one:

```bash
git show 2fb670f:docs/schedule.md
```
