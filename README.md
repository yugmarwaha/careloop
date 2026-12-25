# CareLoop

> Public mirror of a UW-Madison CS639 (Fall 2026) team project. The course's GitLab repository is private. This snapshot of `main` leaves out the AI session logs, the Claude Code hooks, the course handouts and the member reports.

CareLoop reads a patient's scattered medical documents, extracts the facts with their source evidence, flags where the documents disagree, and lets a clinician approve every finding before it reaches a patient summary. It is the final project for CS639 (Mentis), built by a team of four.

CareLoop is a prototype. It holds only synthetic patients and is not a certified medical product.

## What it does and for whom

The users are physicians, nurse practitioners and intake nurses at small outpatient clinics that receive records from other providers. Today they read every prescription, lab report and discharge summary by hand to build a medication list, an allergy list and a history. Disagreements between documents are easy to miss.

In CareLoop:

1. A nurse or clinician signs in and sees only the patients assigned to them.
2. The nurse uploads a prescription, lab report or discharge summary as a PDF or image. A background worker reads it, and the document moves from Queued to Reading to Done, or to Failed with a reason and a **Retry** button.
3. The clinician sees each extracted fact (medication, allergy, diagnosis, lab result) beside the highlighted quote it came from. CareLoop marks a fact Unverified when its quote is not in the document. The clinician approves, corrects or rejects each fact.
4. The clinician reviews possible conflicts, such as a different dose of the same drug or a new prescription for an allergen, with both sources side by side. CareLoop never decides which document is right.
5. The clinician generates a summary built only from approved and corrected facts. Every sentence links to its source document and page.
6. An admin manages user accounts and patient assignments, with no access to clinical content.

The AI never changes a record on its own. It returns JSON that code checks and stores, and a person decides what enters a summary. `docs/spec.md` (section "AI pipeline") describes the checks and where a person can override the AI.

## Deployed app

- URL: <http://136.119.111.84>

The VM serves plain HTTP on port 80. It runs on one Google Compute Engine VM and redeploys from `main` through CI (`docs/deployment.md`). The sign-in accounts are the seeded synthetic users: a nurse, a clinician and an admin at `clinic.example` (`backend/app/seed.py`), and a portal account for each seeded patient at `patient.example`, such as `syn-00001@patient.example` (`data/seed_app.py`). The password is `SEED_PASSWORD` in the VM's `.env`, which the team shares privately. The deployed app holds the eight synthetic patients and their 24 documents, already read (`docs/deployment.md`, "Seed data").

## Run it locally

You need Docker with the Compose plugin. From the repository root:

```bash
docker compose up --build
```

Open <http://localhost:8080>. No `.env` file is needed: the compose file has safe defaults and uses a fake model (`MODEL_PROVIDER=mock`), so no OpenAI API key is needed either. To create the sign-in users, put `SEED_PASSWORD` in your shell (not in a file you commit) and run the command below. `-e SEED_PASSWORD` passes it into the running API container, so it works whether you set it before or after `up`:

```bash
docker compose exec -e SEED_PASSWORD api python -m app.seed
```

To add the eight synthetic patients and their documents, upload them through the API from `data/`, after its setup in [`data/README.md`](data/README.md#seed-a-running-app):

```bash
BASE_URL=http://localhost:8080/api .venv/bin/python seed_app.py
```

The fake model answers every request with nothing, so each document ends Done with 0 facts, and fact review, conflicts and the summary stay empty. To see them filled in, call the real model as described below.

To stop the stack and delete its data, run `docker compose down -v`.

To check the whole stack at once, run `sh smoke-test.sh`. It starts the stack, checks the page and that it is never cached, the API and the worker, and stops it.

To call the real model, copy `.env.example` to `.env`, set `MODEL_PROVIDER=openai` and put your key in `OPENAI_API_KEY` (decision [`ymarwaha/039`](docs/decisions/ymarwaha/039-openai-provider.md)). To work on one part with its own tools (linters, tests, dev servers), read that folder's README: [`backend/`](backend/README.md), [`frontend/`](frontend/README.md), [`data/`](data/README.md) or [`eval/`](eval/README.md). `CLAUDE.md` lists every build, test and lint command.

## Architecture

```mermaid
flowchart LR
    User["Browser<br/>nurse, clinician, admin"] -->|"HTTP, port 80 or 8080"| Web["web<br/>nginx serves the React app"]
    Web -->|"/api"| API["api<br/>FastAPI"]
    API --> DB[("PostgreSQL 16<br/>with pgvector")]
    API -->|"enqueue a document"| Redis[("Redis<br/>RQ queue")]
    Redis --> Worker["worker<br/>RQ"]
    Worker --> DB
    Worker -->|"read, extract, normalize,<br/>embed"| Model["OpenAI API<br/>gpt-6.1-terra<br/>and text-embedding-3-small"]
    API -->|"summary, search"| Model
```

- `web` serves the React and TypeScript app and forwards `/api` to the API. The browser never talks to the model.
- `api` checks sign-in and patient access on every request, stores files and rows, and puts each new document on the queue so it can answer at once.
- `worker` takes a document from the queue, asks the model for its facts, checks the answer, stores the facts and the embeddings, and runs the conflict rules.
- `db` holds the tables and the embeddings in one PostgreSQL database, so every search filters by patient in SQL.
- Every model call goes through the backend or the worker, in `backend/app/model_client.py`. The call signs in with `OPENAI_API_KEY`, which lives only in `.env` (on the VM, `/srv/app/.env`) and is never committed.

The stack is React 19, TypeScript, Vite, Python 3.12, FastAPI, Pydantic, SQLAlchemy, Alembic, RQ, Redis, PostgreSQL 16 with pgvector, and Docker Compose. `docs/spec.md` lists the versions, the data model and the API.

## Data sources

Every patient and document is synthetic. The app stores no real personal data.

- **Synthea.** The eight patients' medications, allergies, disorders and lab values come from [Synthea](https://github.com/synthetichealth/synthea), an open-source synthetic patient generator by The MITRE Corporation (Apache License 2.0). `data/extract_synthea.py` trims its FHIR output into `data/synthea/`.
- **Generated documents.** `data/generate.py` draws 24 documents (discharge summary, lab report and prescription for each patient, some as scanned images) and `data/labels.json`, the hand labels. It plants conflicts, decoys and one hidden prompt injection, so the evaluation can score them.
- **Seed users.** `backend/app/seed.py` creates three users at `clinic.example`, a domain reserved for examples.
- **Seed patients.** `data/seed_app.py` creates the eight patients through the API, assigns the nurse and the clinician, and uploads their documents.

[`data/README.md`](data/README.md) gives the details. [`eval/README.md`](eval/README.md) and `docs/evaluation.md` show how the AI feature was scored on these documents.

## Repository map

Start here. Before you work in a folder, read its `README.md`.

| Path | What it is |
|---|---|
| `CLAUDE.md` | The project instructions that every Claude Code session loads, with every build, test and lint command. |
| [`backend/`](backend/README.md) | The FastAPI backend: the app, the evaluation harness, their tests, and how to run them. |
| [`frontend/`](frontend/README.md) | The React and TypeScript web app, and how to run and test it. |
| [`docs/`](docs/README.md) | The proposal, the specification, the mock-ups, the video, the deployment guide, the decision records, and the other required documents. |
| [`eval/`](eval/README.md) | The evaluation cases, the script that runs them, and the results. |
| [`data/`](data/README.md) | The synthetic patients from Synthea, the scripts that build them, and their tests. |
| `smoke-test.sh` | Starts the stack, checks the page (and that it is sent with `no-cache` and a missing bundle is a 404), the API and the worker together, and stops it. CI runs it on `main` and on branches with an open merge request. |
| `docker-compose.yml` | The whole stack: web, api, worker, PostgreSQL with pgvector, and Redis. `docker compose up --build` starts it. The VM runs the same file with the images CI built. |
| `docker-compose.eval.yml` | Dev only: publishes the database on `127.0.0.1:5433` so the evaluation, run on the host, can reach its `careloop_eval` database. |
| `deploy-on-vm.sh` | Runs on the VM, called by the `deploy` CI job: pulls the new images, restarts the stack in `/srv/app` over plain HTTP on port 80, and runs the seed. See `docs/deployment.md`. |
| `.gitlab-ci.yml` | The CI pipeline: lint and test jobs, the smoke test, SAST, and secret detection; on `main` only, `build-images` and `deploy`, which signs in to Google Cloud through Workload Identity Federation with no stored secret. |
| `.gitignore` | Keeps `.env` files, credentials, and build output out of Git. |
| `.env.example` | Every environment variable the app reads, with safe sample values. Copy it to `.env`. |
| `.claude/rules/` | The team rules that every Claude Code session loads: commits, merge requests, the README map, and the design rules. |
| `.claude/skills/` | The writing skills `technical-writing`, `unslop`, and `writing-for-agents`, and `challenge`, which re-checks a finished change for false assumptions (run it with `/challenge`). |

## Credits

- [Synthea](https://github.com/synthetichealth/synthea) (The MITRE Corporation, Apache License 2.0) generates the synthetic patients.
- OpenAI's `gpt-6.1-terra` and `text-embedding-3-small`, through the OpenAI API, read the documents and write the summaries.
- The open-source libraries listed in `backend/requirements.txt` and `frontend/package.json`, among them FastAPI, Pydantic, SQLAlchemy, Alembic, RQ, pgvector, React, React Router, Vite and Vitest.
- The documents embed the Bitstream Vera font that ships with reportlab, which draws them.
- We built the application from the course template, not from a starter application. The Google Cloud deployment follows the P3 deployment pattern (`docs/deployment.md`).
- A physician at VCU Health reviewed the idea and the mock-ups and shaped the plan (`docs/proposal.md`).
- Claude Code (Anthropic) helped write the code and documents.

## Team

- Devansh Gupta
- Rishabh Aggarwal
- Samarth Bhargava
- Yug Marwaha

Each member's area is in the team table of `docs/proposal.md`.
