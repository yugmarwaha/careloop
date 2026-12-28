# Schedule

> Kept as a record of the course project. Where it names `docs/spec.md`, see [`specs/`](specs/README.md).

This schedule finishes every task in `requirements.md` by Mon Nov 30, 11:59 PM, ahead of the course deadlines. Each task is split into checkpoints, and each teammate owns one slice of the app through every layer: screens, API, tables, AI, tests, and documents. The order in which to do the checkpoints is in [`workflow.md`](workflow.md).

## Read a checkpoint ID

A checkpoint ID such as `RT7CP3` has three parts:

| Part | Example | Meaning |
|---|---|---|
| Teammate letter | `R` | Who owns the checkpoint. |
| Task | `T7` | The task in `requirements.md` that the checkpoint belongs to. `T7` is **T7 — Evaluation of the AI feature**. |
| Checkpoint number | `CP3` | The teammate's own third checkpoint in that task. |

So `RT7CP3` is Rishabh's third checkpoint in T7. Each teammate numbers checkpoints separately in each task, so `RT7CP1` and `YT7CP1` are two different pieces of work.

| Letter | Teammate | NetID |
|---|---|---|
| `S` | Samarth | sbhargava24 |
| `Y` | Yug | ymarwaha |
| `D` | Devansh | dgupta57 |
| `R` | Rishabh | raggarwal24 |

## Work a checkpoint

- Work on a branch named `<first-name>/<checkpoint-id>-<short-name>`, for example `rishabh/RT4CP6-fact-review`. One branch carries a group of your own checkpoints that you can finish without waiting for anyone; name it after the first. Push it and open its merge request before you start the next branch, and do not come back to it.
- Open one merge request per branch, and start its title with every checkpoint ID it completes, such as `YT4CP2, YT5CP1: …`.
- Commit the unit tests with the code they test.
- In the checkpoint's own merge request, change its **Done** mark in this file from ⬜ to ✅. The tick then shows on `main` when the merge request merges. Use the emoji, not `[x]`: a checkbox inside a table cell renders as plain text.
- A checkpoint is done when its merge request is merged to `main`. A checkpoint starts only when everything in its **Needs** column in `workflow.md` is merged, or is your own work on the branch you start from. Start that branch from your unmerged branch, not from `main`.
- Name the reviewer by this rotation. From Nov 21 to Nov 25, Samarth's merge requests go to Yug, Yug's to Devansh, Devansh's to Rishabh, and Rishabh's to Samarth. From Nov 26, the rotation runs the other way: Samarth to Rishabh, Rishabh to Devansh, Devansh to Yug, and Yug to Samarth.

## Who owns which slice

| Teammate | Slice | Screens |
|---|---|---|
| Samarth | Access, retrieval, and safety | 1 Sign in, 8 Admin, evidence search |
| Yug | Documents and extraction | 3 Patient workspace, 7 Timeline |
| Devansh | Patients and conflicts | 2 Patient list, 5 Possible conflicts |
| Rishabh | Review and summary | 4 Fact review, 6 Summary |

## Course dates that do not move

| Date | What happens | Where this schedule is |
|---|---|---|
| Sun Nov 22 | The **Proposal feedback** issue arrives. | The T2 feedback checkpoints start. |
| Wed Nov 25, 11:59 PM | Optional first version of the specification. | `RT3CP3` merges it. |
| Tue Dec 1, 11:59 PM | Proposal changes are due. | Done by Nov 27. |
| Tue Dec 8, 11:59 PM | Final submission. | Done by Nov 30. |
| Thu Dec 10 | Second timed rehearsal. | After this schedule. |
| Fri Dec 11, 5:05 to 7:05 PM | Expo. Every member attends, two members present, and everyone evaluates. | After this schedule. |

Nov 26 is Thanksgiving. Its checkpoints are small enough to move to the morning of Nov 27 without delaying anyone.

## Day by day

`ST1CP2`, `YT1CP2`, `DT1CP2`, and `RT1CP2` (review duty) run on every day from Nov 21 to Nov 30.

| Day | Samarth | Yug | Devansh | Rishabh |
|---|---|---|---|---|
| Sat Nov 21 | `ST1CP1`, `ST0CP1`, `ST2CP1`, `ST4CP1`, `ST6CP1` | `YT1CP1`, `YT0CP1`, `YT2CP1`, `YT4CP1`, `YT6CP1`, `YT4CP10` | `DT1CP1`, `DT0CP1`, `DT2CP1`, `DT4CP1` | `RT1CP1`, `RT0CP1`, `RT2CP1`, `RT2CP2` |
| Sun Nov 22 | `ST0CP2`, `ST4CP2`, `ST5CP1`, `ST2CP2` | `YT0CP2`, `YT4CP2`, `YT4CP3`, `YT4CP11`, `YT2CP2` | `DT0CP2`, `DT5CP1`, `DT2CP2` | `RT0CP2`, `RT4CP2`, `RT5CP1`, `RT2CP3` |
| Mon Nov 23 | `ST4CP3`, `ST4CP4`, `ST3CP1` | `YT4CP4`, `YT5CP1`, `YT3CP1` | `DT7CP1`, `DT3CP1`, `DT3CP2` | `RT7CP1`, `RT3CP1`, `RT3CP2` |
| Tue Nov 24 | `ST4CP5`, `ST6CP2`, `ST3CP2` | `YT4CP5`, `YT4CP6`, `YT3CP2` | `DT4CP3`, `DT4CP4`, `DT7CP2` | `RT4CP3`, `RT4CP4` |
| Wed Nov 25 | `ST4CP6`, `ST4CP7`, `ST3CP3` | `YT4CP7`, `YT6CP2`, `YT3CP3` | `DT4CP5`, `DT6CP1`, `DT3CP3` | `RT4CP5`, `RT3CP3` |
| Thu Nov 26 | `ST4CP8`, `ST7CP1`, `ST8CP1` | `YT4CP8`, `YT7CP1`, `YT8CP1` | `DT4CP6`, `DT4CP7` | `RT4CP6`, `RT4CP7` |
| Fri Nov 27 | `ST4CP9`, `ST8CP2` | `YT7CP2`, `YT8CP2` | `DT4CP8`, `DT4CP9`, `DT8CP1`, `DT10CP1` | `RT4CP8`, `RT7CP2`, `RT8CP1` |
| Sat Nov 28 | `ST7CP2`, `ST8CP3` | `YT4CP9`, `YT3CP4` | `DT7CP3`, `DT3CP4` | `RT4CP9`, `RT6CP1`, `RT8CP2` |
| Sun Nov 29 | `ST7CP3`, `ST5CP2`, `ST3CP4`, `ST9CP1`, `ST10CP1` | `YT7CP3`, `YT5CP2`, `YT9CP1`, `YT10CP1` | `DT7CP4`, `DT5CP2`, `DT8CP2`, `DT9CP1`, `DT10CP2` | `RT7CP3`, `RT5CP2`, `RT9CP1`, `RT10CP1`, `RT10CP2` |
| Mon Nov 30 | `ST8CP4`, `ST10CP2`, `ST11CP1`, `ST9CP2`, `ST11CP2` | `YT8CP3`, `YT11CP1`, `YT9CP2`, `YT11CP2` | `DT7CP5`, `DT9CP2`, `DT11CP1`, `DT9CP3`, `DT11CP2` | `RT3CP4`, `RT11CP1`, `RT9CP2`, `RT9CP3`, `RT11CP2`, `RT10CP3` |

## Checkpoints by teammate

Each teammate's checkpoints are in one table, in order of due date. A checkpoint that spans several days, such as review duty, is listed under its last day. The **Task** column names the task in `requirements.md` the checkpoint belongs to.

### Samarth

| Done | Due | Checkpoint | Task | What to do |
|---|---|---|---|---|
| ✅ | Nov 21 | `ST0CP1` | T0 Verify AI session logging | Open a Claude Code session in the repository, check that a new log is committed in `ai_log/`, push the branch, and check that the log is on the remote. |
| ✅ | Nov 21 | `ST1CP1` | T1 Team, repository and workflow | Run `git config user.email <netid>@wisc.edu` in the repository before your first commit. The course credits work by commit email. |
| ✅ | Nov 21 | `ST2CP1` | T2 Proposal and mock-ups | In `docs/proposal.md`, rewrite your row of the team table and your bullet of the evaluation plan to match this schedule. |
| ✅ | Nov 21 | `ST4CP1` | T4 Build the application | Create the FastAPI app in `backend/`: settings read from the environment, a PostgreSQL session, Alembic migrations, and a health endpoint. Add `backend/README.md`, the new variables in `.env.example`, and the run and test commands in `CLAUDE.md`. |
| ✅ | Nov 21 | `ST6CP1` | T6 Deployment | Set up Workload Identity Federation and the deploy service account from the P3 deployment guide. Use this repository's path and the branch `main` in the attribute condition. |
| ✅ | Nov 22 | `ST0CP2` | T0 Verify AI session logging | Run a Claude Code session on a second day. R10 needs logs on at least two different days. |
| ✅ | Nov 22 | `ST4CP2` | T4 Build the application | Add the `users` and `patient_assignments` tables and their migration. Seed one synthetic user for each role: nurse, clinician, and admin. |
| ✅ | Nov 22 | `ST5CP1` | T5 CI pipeline | Add mypy to the `python-lint` job, and check that `backend-tests` runs pytest with `MODEL_PROVIDER: mock`. |
| ✅ | Nov 23 | `ST3CP1` | T3 Specification | In `docs/spec.md`, write the **Data model** and **API** rows for the tables and endpoints you own in T4. |
| ✅ | Nov 23 | `ST4CP3` | T4 Build the application | Add log in, log out, and current user endpoints with hashed passwords. Add the role check and the patient-access dependency that every patient route uses. |
| ✅ | Nov 23 | `ST4CP4` | T4 Build the application | Write the module that checks every model output before use: the Pydantic schema, units, and dates. Add the fixed instruction that wraps document text as untrusted data in every prompt. |
| ✅ | Nov 24 | `ST3CP2` | T3 Specification | Write the **Acceptance criteria** rows for sign-in and patient access, and the **AI pipeline** part for validation, guardrails, and retrieval. |
| ✅ | Nov 24 | `ST4CP5` | T4 Build the application | Build the sign-in screen (mock-up 1), the auth context, and route guards by role. Also add `SESSION_HOURS: ${SESSION_HOURS:-12}` to `x-backend-env` in `docker-compose.yml`: Compose passes only the variables it lists, so today a `SESSION_HOURS` in `.env` never reaches the API. |
| ✅ | Nov 24 | `ST6CP2` | T6 Deployment | Add the deploy job that deploys `main` to the VM with no stored secret. Check that the scaffold is live at the public URL. |
| ✅ | Nov 25 | `ST3CP3` | T3 Specification | Write the **Roles and access control** section: what each role can see and do, and how the backend checks it on every request. |
| ✅ | Nov 25 | `ST4CP6` | T4 Build the application | Add list, add, and deactivate users, and assign and unassign staff to patients. Admin responses hold no clinical content. |
| ✅ | Nov 25 | `ST4CP7` | T4 Build the application | Add the `document_chunks` table with pgvector. The worker splits each document's text into chunks and embeds them with the Vertex AI embedding model. |
| ✅ | Nov 26 | `ST4CP8` | T4 Build the application | Build the admin screen (mock-up 8): users and patient assignments. |
| ✅ | Nov 26 | `ST7CP1` | T7 Evaluation of the AI feature | Write five cases: mg and mcg units, invalid model output, a search for one patient that returns no other patient's text, an injection in a correction note, and an injection in retrieved text. Tag the last three `security`. |
| ✅ | Nov 26 | `ST8CP1` | T8 Security, privacy and responsible AI | Start `docs/threat-model.md`: the data-flow diagram, the trust boundaries, and the threats to access control and retrieval. |
| ✅ | Nov 22 to 27 | `ST2CP2` | T2 Proposal and mock-ups | Fix the feedback checklist items for **Problem and user** and **Risks** in `docs/proposal.md`. Leave the issue open, because the check closes it. |
| ✅ | Nov 27 | `ST4CP9` | T4 Build the application | Add the patient-scoped search API, filtered by patient inside the SQL query, and the search panel on the fact review screen. |
| ✅ | Nov 27 | `ST8CP2` | T8 Security, privacy and responsible AI | Test that an unassigned user gets an error on every patient route, including search, and that an admin cannot read clinical content. |
| ✅ | Nov 28 | `ST7CP2` | T7 Evaluation of the AI feature | Score each validation and security case against its criteria. |
| ✅ | Nov 28 | `ST8CP3` | T8 Security, privacy and responsible AI | Run ten document pairs that differ only in the patient's name and sex. Compare the facts, conflicts, and summaries, and keep every difference for `docs/evaluation.md`. |
| ✅ | Nov 29 | `ST3CP4` | T3 Specification | Update your rows in `docs/spec.md` to match what you built. |
| ✅ | Nov 29 | `ST5CP2` | T5 CI pipeline | Add the missing unit tests for your T4 code. All of them pass in CI with the fake model. |
| ✅ | Nov 29 | `ST7CP3` | T7 Evaluation of the AI feature | Fix the failures in your slice and write your part of `docs/evaluation.md`: the scores, the failures, and what you changed. |
| ✅ | Nov 29 | `ST9CP1` | T9 Documentation | Bring `backend/README.md` up to date with what is in the folder. |
| ⬜ | Nov 29 | `ST10CP1` | T10 Video | Record sign-in, admin, and evidence search on the deployed app, with captions. |
| ✅ | Nov 21 to 30 | `ST1CP2` | T1 Team, repository and workflow | Review every merge request that names you within 48 hours. The rotation is in **Work a checkpoint**. |
| ✅ | Nov 30 | `ST8CP4` | T8 Security, privacy and responsible AI | Merge the threat entries, and check that prompt injection is covered on every path that reaches the model. |
| ✅ | Nov 30 | `ST9CP2` | T9 Documentation | Write `docs/sbhargava24.md`: what you built, which AI sessions you used, and how you checked the AI's work. |
| ⬜ | Nov 30 | `ST10CP2` | T10 Video | Check every frame for secrets, real personal data, and unreadable text. Review the merge request that adds `demo.mp4`. |
| ⬜ | Nov 30 | `ST11CP1` | T11 Expo | Write short answers on security, fairness, and evaluation results for expo questions. |
| ⬜ | Nov 30 | `ST11CP2` | T11 Expo | Give the full 10-minute demo once, with a timer. The second rehearsal is Dec 10. |

### Yug

| Done | Due | Checkpoint | Task | What to do |
|---|---|---|---|---|
| ✅ | Nov 21 | `YT0CP1` | T0 Verify AI session logging | Open a Claude Code session, check that a new log is committed in `ai_log/`, push, and check that the log is on the remote. |
| ✅ | Nov 21 | `YT1CP1` | T1 Team, repository and workflow | Run `git config user.email <netid>@wisc.edu` in the repository before your first commit. |
| ✅ | Nov 21 | `YT2CP1` | T2 Proposal and mock-ups | In `docs/proposal.md`, rewrite your row of the team table and your bullet of the evaluation plan to match this schedule. |
| ✅ | Nov 21 | `YT4CP1` | T4 Build the application | Write the one module that calls Gemini on Vertex AI. It sets a 60-second timeout, retries up to three times, raises a typed error on failure, and has a fake client that tests select with `MODEL_PROVIDER=mock`. |
| ✅ | Nov 21 | `YT4CP10` | T4 Build the application | Create the Vite, React, and TypeScript app in `frontend/` with a router and a typed API client. Add `frontend/README.md` and the run, lint, and test commands in `CLAUDE.md`. |
| ✅ | Nov 21 | `YT6CP1` | T6 Deployment | Create the e2-medium VM with Docker, attach a service account that can call Vertex AI, and put `.env` on the server only. |
| ✅ | Nov 22 | `YT0CP2` | T0 Verify AI session logging | Run a Claude Code session on a second day. |
| ✅ | Nov 22 | `YT4CP2` | T4 Build the application | Write the Dockerfiles and `docker-compose.yml` for web, api, worker, PostgreSQL with pgvector, and Redis. Add the `docker compose up` steps to `CLAUDE.md`. |
| ✅ | Nov 22 | `YT4CP3` | T4 Build the application | Agree the shared Pydantic `Fact` schema with all four members in a 30-minute call. Add the `documents` and `facts` tables and their migration. |
| ✅ | Nov 22 | `YT4CP11` | T4 Build the application | Add the `patients` table and its migration. Do it first thing, because `patient_assignments` depends on it. |
| ✅ | Nov 23 | `YT3CP1` | T3 Specification | Write the **Data model** and **API** rows for the tables and endpoints you own in T4. |
| ✅ | Nov 23 | `YT4CP4` | T4 Build the application | Add Redis and the RQ worker. A document moves through Queued, Reading, Done, and Failed, and Failed stores the reason. |
| ✅ | Nov 23 | `YT5CP1` | T5 CI pipeline | Add a CI job that runs `smoke-test.sh`: it starts the stack with `docker compose up`, checks the page, `/api/health` and one document through the queue and the worker, and stops the stack. |
| ✅ | Nov 24 | `YT3CP2` | T3 Specification | Write the **Acceptance criteria** rows for upload, background reading, and failure messages, and the **AI pipeline** part for extraction. |
| ✅ | Nov 24 | `YT4CP5` | T4 Build the application | Add upload (type and size check, save to the volume, enqueue), list, get, file download, and retry. |
| ✅ | Nov 24 | `YT4CP6` | T4 Build the application | Gemini reads each PDF or image and returns facts with a quote, a page, and a confidence. Every output passes the validation module before it is stored. Then make `smoke-test.sh` upload a document through the API with the fake model and require Done. In `docs/threat-model.md`, turn each threat marked **Planned in `YT4CP6`** into **Done**, or say what changed. |
| ✅ | Nov 25 | `YT3CP3` | T3 Specification | Fill the **Stack** table with exact versions and the host. |
| ✅ | Nov 25 | `YT4CP7` | T4 Build the application | Build the upload and status screen (mock-up 3): upload, a status label for each document, polling, the failure reason, and **Retry**. |
| ✅ | Nov 25 | `YT6CP2` | T6 Deployment | Check that the worker on the VM calls Vertex AI through the attached service account, with no key file on the server. |
| ✅ | Nov 26 | `YT4CP8` | T4 Build the application | Add the timeline API and screen (mock-up 7): approved facts in date order. |
| ✅ | Nov 26 | `YT7CP1` | T7 Evaluation of the AI feature | Write five cases with hand labels: one prescription, one lab report, one discharge summary, one scanned image, and a PDF with a hidden injection tagged `security`. |
| ✅ | Nov 26 | `YT8CP1` | T8 Security, privacy and responsible AI | Check each file's type by its content, not its name. Enforce the size limit and the per-user upload limit. |
| ✅ | Nov 22 to 27 | `YT2CP2` | T2 Proposal and mock-ups | Fix the feedback checklist items for **Architecture**, **Stack and why**, and **Deployment**. |
| ✅ | Nov 27 | `YT7CP2` | T7 Evaluation of the AI feature | Score extraction by precision and recall for each field against the hand labels. A case passes at an F1 score of 0.9 or higher. |
| ✅ | Nov 27 | `YT8CP2` | T8 Security, privacy and responsible AI | Add the threats for file upload and for injection hidden in documents, with how each is reduced. |
| ✅ | Nov 28 | `YT3CP4` | T3 Specification | Update your rows in `docs/spec.md` to match what you built. |
| ✅ | Nov 28 | `YT4CP9` | T4 Build the application | Use retrieval to find related facts in the patient's other documents. The model flags contradictions as C5 conflicts, which go through the same review. |
| ✅ | Nov 29 | `YT5CP2` | T5 CI pipeline | Add the missing unit tests for your T4 code. All of them pass in CI with the fake model. |
| ✅ | Nov 29 | `YT7CP3` | T7 Evaluation of the AI feature | Fix the failures in your slice and write your part of `docs/evaluation.md`. |
| ✅ | Nov 29 | `YT9CP1` | T9 Documentation | Rewrite `README.md`: what the app does and for whom, the deployed URL, how to run it locally, the architecture diagram, the data sources, and credits. |
| ⬜ | Nov 29 | `YT10CP1` | T10 Video | Record upload, processing status, and the timeline on the deployed app, with captions. |
| ✅ | Nov 21 to 30 | `YT1CP2` | T1 Team, repository and workflow | Review every merge request that names you within 48 hours. |
| ✅ | Nov 30 | `YT8CP3` | T8 Security, privacy and responsible AI | Scan the full history for keys and key files. Check that `.env.example` lists every variable and that `.gitignore` covers `.env`. |
| ✅ | Nov 30 | `YT9CP2` | T9 Documentation | Write `docs/ymarwaha.md`: what you built, which AI sessions you used, and how you checked the AI's work. |
| ⬜ | Nov 30 | `YT11CP1` | T11 Expo | Put `demo.mp4` on the expo laptop for offline use, and write the checklist for a charged laptop and phone. |
| ⬜ | Nov 30 | `YT11CP2` | T11 Expo | Give the full 10-minute demo once, with a timer. |

### Devansh

| Done | Due | Checkpoint | Task | What to do |
|---|---|---|---|---|
| ✅ | Nov 21 | `DT0CP1` | T0 Verify AI session logging | Open a Claude Code session, check that a new log is committed in `ai_log/`, push, and check that the log is on the remote. |
| ✅ | Nov 21 | `DT1CP1` | T1 Team, repository and workflow | Run `git config user.email <netid>@wisc.edu` in the repository before your first commit. |
| ✅ | Nov 21 | `DT2CP1` | T2 Proposal and mock-ups | In `docs/proposal.md`, rewrite your row of the team table and your bullet of the evaluation plan to match this schedule. |
| ✅ | Nov 21 | `DT4CP1` | T4 Build the application | Turn Synthea patients into 8 patients and 24 documents (prescriptions, lab reports, and discharge summaries) as PDFs. Render some as images to imitate scans, and plant the known conflicts. Commit the script and `data/README.md`, which names Synthea as the source. |
| ✅ | Nov 22 | `DT0CP2` | T0 Verify AI session logging | Run a Claude Code session on a second day. |
| ✅ | Nov 22 | `DT5CP1` | T5 CI pipeline | Record model responses for the synthetic documents as fixtures that unit tests load through the fake client. |
| ✅ | Nov 23 | `DT3CP1` | T3 Specification | Write the **Data model** and **API** rows for the tables and endpoints you own in T4. |
| ✅ | Nov 23 | `DT3CP2` | T3 Specification | Write the **Acceptance criteria** rows for the conflict rules, and the **AI pipeline** part for normalization and conflicts. |
| ✅ | Nov 23 | `DT7CP1` | T7 Evaluation of the AI feature | Write `eval/run_eval.py`. It reads `eval/cases.jsonl`, runs each case through the real pipeline, calls the scorer for the case type, and writes `eval/results.json`. |
| ✅ | Nov 24 | `DT4CP3` | T4 Build the application | Add create, list, and get. The list returns only assigned patients, with the count of facts that wait for review. Then show the patient's name, MRN and age in the patient workspace heading (`frontend/src/pages/PatientWorkspace.tsx`, marked `TODO(DT4CP3)`). |
| ✅ | Nov 24 | `DT4CP4` | T4 Build the application | The model returns each drug's generic name and class as structured output. Cache the result in a `drug_aliases` table. |
| ✅ | Nov 24 | `DT7CP2` | T7 Evaluation of the AI feature | Write five cases (C1, C2, C3, C4, and a decoy that must not be flagged) with hand labels, and the scorer: a case passes when the detected set equals the expected set. |
| ✅ | Nov 25 | `DT3CP3` | T3 Specification | Fill the **Scope summary** with the counts of screens, roles, tables, and endpoints. |
| ✅ | Nov 25 | `DT4CP5` | T4 Build the application | Add the `conflicts` table. After extraction, the worker runs C1 (dose, frequency, or route), C2 (allergy and medication), C3 (stopped drug listed as active), and C4 (required information missing). |
| ✅ | Nov 25 | `DT6CP1` | T6 Deployment | Run the seed script on the deployed database: the synthetic users, patients, and documents. |
| ✅ | Nov 26 | `DT4CP6` | T4 Build the application | Add list, resolve with a note, and dismiss. Each action records an audit entry. |
| ✅ | Nov 26 | `DT4CP7` | T4 Build the application | Build the patient list (mock-up 2) with **Create patient** and the count of facts to review. |
| ✅ | Nov 22 to 27 | `DT2CP2` | T2 Proposal and mock-ups | Fix the feedback checklist items for **Why AI is the core**, **Data**, and **Evaluation plan**. |
| ✅ | Nov 27 | `DT4CP8` | T4 Build the application | Build the conflicts screen (mock-up 5): both sources side by side, resolve with a note, or dismiss. |
| ✅ | Nov 27 | `DT4CP9` | T4 Build the application | Add the open-conflict count and the summary status to the patient list. |
| ✅ | Nov 27 | `DT8CP1` | T8 Security, privacy and responsible AI | Add the threats for normalization and conflict detection, with how each is reduced. |
| ⬜ | Nov 27 | `DT10CP1` | T10 Video | Write the script and captions for 1:45 to 2:30: the problem and the user, the workflow, how the AI works and how its output is checked, and the team. |
| ✅ | Nov 28 | `DT3CP4` | T3 Specification | Update your rows and the scope counts to match what was built. |
| ✅ | Nov 28 | `DT7CP3` | T7 Evaluation of the AI feature | Run all 20 cases against the real model and commit `eval/results.json`. |
| ✅ | Nov 29 | `DT5CP2` | T5 CI pipeline | Add the missing unit tests for your T4 code. All of them pass in CI with the fake model. |
| ✅ | Nov 29 | `DT7CP4` | T7 Evaluation of the AI feature | Fix the failures in your slice and write your part of `docs/evaluation.md`. |
| ✅ | Nov 29 | `DT8CP2` | T8 Security, privacy and responsible AI | Fix each high or critical SAST and secret-detection finding on `main`, or explain it in the threat model. |
| ⬜ | Nov 29 | `DT9CP1` | T9 Documentation | Bring `eval/README.md` and `data/README.md` up to date. |
| ⬜ | Nov 29 | `DT10CP2` | T10 Video | Record the patient list and conflicts on the deployed app, with captions. |
| ✅ | Nov 21 to 30 | `DT1CP2` | T1 Team, repository and workflow | Review every merge request that names you within 48 hours. |
| ✅ | Nov 30 | `DT7CP5` | T7 Evaluation of the AI feature | Run the cases again, commit the new `eval/results.json`, and finish `docs/evaluation.md`: how you scored, the score table, and the fairness results. |
| ✅ | Nov 30 | `DT9CP2` | T9 Documentation | Clone into an empty folder, follow `README.md`, and check that `docker compose up` starts the app. |
| ✅ | Nov 30 | `DT9CP3` | T9 Documentation | Write `docs/dgupta57.md`: what you built, which AI sessions you used, and how you checked the AI's work. |
| ✅ | Nov 30 | `DT11CP1` | T11 Expo | Prepare a tested demo patient and documents, and a script that resets them between rounds. |
| ⬜ | Nov 30 | `DT11CP2` | T11 Expo | Give the full 10-minute demo once, with a timer. |

### Rishabh

| Done | Due | Checkpoint | Task | What to do |
|---|---|---|---|---|
| ✅ | Nov 21 | `RT0CP1` | T0 Verify AI session logging | Open a Claude Code session, check that a new log is committed in `ai_log/`, push, and check that the log is on the remote. |
| ✅ | Nov 21 | `RT1CP1` | T1 Team, repository and workflow | Run `git config user.email <netid>@wisc.edu` in the repository before your first commit. |
| ✅ | Nov 21 | `RT2CP1` | T2 Proposal and mock-ups | In `docs/proposal.md`, rewrite your row of the team table and your bullet of the evaluation plan to match this schedule. |
| ✅ | Nov 21 | `RT2CP2` | T2 Proposal and mock-ups | Replace the schedule table in `docs/proposal.md` with the milestones and owners in this file. |
| ✅ | Nov 22 | `RT0CP2` | T0 Verify AI session logging | Run a Claude Code session on a second day. |
| ✅ | Nov 22 | `RT4CP2` | T4 Build the application | Build the shared components from the mock-ups' `style.css`: 16 px base text, WCAG 2.1 AA colour tokens, buttons, labelled fields, status labels, visible focus, and the page layout. |
| ✅ | Nov 22 | `RT5CP1` | T5 CI pipeline | Add ESLint to the `lint` stage and a Vitest job to the `test` stage for `frontend/`. Keep `typescript-typecheck`. |
| ✅ | Nov 23 | `RT3CP1` | T3 Specification | Write the **Data model** and **API** rows for the tables and endpoints you own in T4. |
| ✅ | Nov 23 | `RT3CP2` | T3 Specification | Write the **Acceptance criteria** rows for fact review, the summary, the audit log, and accessibility, and the **AI pipeline** part for the summary and its checks. |
| ✅ | Nov 23 | `RT7CP1` | T7 Evaluation of the AI feature | Write five cases with hand labels: a rejected fact is excluded, every sentence is cited, a corrected value is used, the summary is out of date after an upload, and a made-up quote is marked Unverified. |
| ✅ | Nov 24 | `RT4CP3` | T4 Build the application | Add the `audit_log` table, a `record_audit()` helper that every review action calls, and the audit API. |
| ✅ | Nov 24 | `RT4CP4` | T4 Build the application | Add the `fact_reviews` table and the fact API: list a patient's facts, approve, correct, and reject. Each action records an audit entry. |
| ✅ | Nov 25 | `RT3CP3` | T3 Specification | Fill the **Screens** table, then merge the first version of `docs/spec.md` to `main` by 11:59 PM. |
| ✅ | Nov 25 | `RT4CP5` | T4 Build the application | After extraction, the worker marks a fact Unverified when its quote is not on the cited page. |
| ✅ | Nov 26 | `RT4CP6` | T4 Build the application | Build the fact review screen (mock-up 4): each fact beside its highlighted source, with approve, correct, and reject. |
| ✅ | Nov 26 | `RT4CP7` | T4 Build the application | Add the `summaries` and `summary_sentences` tables. Generate the summary from approved and corrected facts only, with fact IDs on each sentence. The citation check drops uncited sentences. A new upload marks the summary out of date. |
| ✅ | Nov 22 to 27 | `RT2CP3` | T2 Proposal and mock-ups | Fix the feedback checklist items for **What the application does**, **Mock-ups**, **Features**, **Team**, and **Schedule**. |
| ✅ | Nov 27 | `RT4CP8` | T4 Build the application | Build the summary screen (mock-up 6): generate, citations that open the source page, **Copy to clinic note**, **Print**, and the out-of-date notice. |
| ✅ | Nov 27 | `RT7CP2` | T7 Evaluation of the AI feature | Score each summary case against its criteria. |
| ✅ | Nov 27 | `RT8CP1` | T8 Security, privacy and responsible AI | Add the threats for correction notes and the summary, with how each is reduced. |
| ✅ | Nov 28 | `RT4CP9` | T4 Build the application | Use every screen with the keyboard only, check contrast and labels, and fix what fails. |
| ✅ | Nov 28 | `RT6CP1` | T6 Deployment | Run the whole main workflow on the public URL with the seed data. Open an issue for each break and name its owner. |
| ✅ | Nov 28 | `RT8CP2` | T8 Security, privacy and responsible AI | Check that every fact, conflict, and summary sentence shows its source and that a clinician can override it. Check that notes render as plain text. Write where this happens in `docs/spec.md`. |
| ✅ | Nov 29 | `RT5CP2` | T5 CI pipeline | Add the missing unit tests and the end-to-end test of the main workflow. All of them pass in CI with the fake model. |
| ✅ | Nov 29 | `RT7CP3` | T7 Evaluation of the AI feature | Fix the failures in your slice and write your part of `docs/evaluation.md`. |
| ✅ | Nov 29 | `RT9CP1` | T9 Documentation | Bring `frontend/README.md` up to date with what is in the folder. |
| ⬜ | Nov 29 | `RT10CP1` | T10 Video | Build the scene with the architecture diagram and how the app checks the model's output. |
| ⬜ | Nov 29 | `RT10CP2` | T10 Video | Record fact review and the summary on the deployed app, with captions. |
| ⬜ | Nov 30 | `RT10CP3` | T10 Video | Assemble the scenes in HyperFrames and render `docs/video/demo.mp4`: 1:45 to 2:30 long and 50 MB or less. |
| ⬜ | Nov 21 to 30 | `RT1CP2` | T1 Team, repository and workflow | Review every merge request that names you within 48 hours. |
| ✅ | Nov 30 | `RT3CP4` | T3 Specification | Update your rows, write **Changes since the first version**, and merge the final `docs/spec.md`. |
| ✅ | Nov 30 | `RT9CP2` | T9 Documentation | Write `docs/raggarwal24.md`: what you built, which AI sessions you used, and how you checked the AI's work. |
| ✅ | Nov 30 | `RT9CP3` | T9 Documentation | Go through the submission checklist in `requirements.md`. Fix each gap or give it to its owner. |
| ⬜ | Nov 30 | `RT11CP1` | T11 Expo | Write the 10-minute demo plan, minute by minute, from the guidelines. |
| ⬜ | Nov 30 | `RT11CP2` | T11 Expo | Give the full 10-minute demo once, with a timer. |

## Checkpoint counts by task

| Task | Samarth | Yug | Devansh | Rishabh |
|---|---|---|---|---|
| T0 | 2 | 2 | 2 | 2 |
| T1 | 2 | 2 | 2 | 2 |
| T2 | 2 | 2 | 2 | 3 |
| T3 | 4 | 4 | 4 | 4 |
| T4 | 9 | 11 | 8 | 8 |
| T5 | 2 | 2 | 2 | 2 |
| T6 | 2 | 2 | 1 | 1 |
| T7 | 3 | 3 | 5 | 3 |
| T8 | 4 | 3 | 2 | 2 |
| T9 | 2 | 2 | 3 | 3 |
| T10 | 2 | 1 | 2 | 3 |
| T11 | 2 | 2 | 2 | 2 |
| Done | 32 of 36 | 33 of 36 | 31 of 35 | 29 of 35 |
| **Total** | **36** | **36** | **35** | **35** |

The **Done** row counts the ✅ rows in each teammate's table. When you tick a checkpoint, add one to your count.
