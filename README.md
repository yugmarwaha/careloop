# CareLoop

CareLoop reads a patient's scattered medical documents, pulls out the facts with the evidence for each one, and flags where the documents disagree. A clinician approves every fact before it reaches a patient summary.

It is a prototype, not a certified medical product, and it holds only synthetic patients. Never put real patient information in it.

## What it does

Small outpatient clinics receive prescriptions, lab reports and discharge summaries from other providers, and staff read them by hand to build a medication list, an allergy list and a history. Disagreements between documents are easy to miss.

1. **Upload.** A nurse or clinician uploads a document as a PDF or image for a patient assigned to them. A background worker reads it.
2. **Review.** Each medication, allergy, diagnosis and lab result appears beside the quote it came from. The clinician approves, corrects or rejects it.
3. **Resolve.** Possible conflicts, such as two doses of one drug or a prescription for a known allergen, are shown with both sources side by side. CareLoop never decides which is right.
4. **Summarize.** The summary uses only approved and corrected facts, and every sentence links to its source page.

Patients can sign in to a portal to see their own records and tell the clinic when something looks wrong. Admins manage accounts and patient assignments, with no access to clinical content.

## Screenshots

Every patient and document shown is synthetic.

<p align="center">
  <img src="docs/screenshots/worklist-light.jpg" alt="The patient worklist in light mode, with one patient open to show two metformin doses that disagree" width="100%">
  <br><br>
  <b>Worklist.</b> Who needs attention, and the quotes that disagree.
</p>

<br>

<p align="center">
  <img src="docs/screenshots/worklist-dark.jpg" alt="The same patient worklist in dark mode" width="100%">
  <br><br>
  <b>Worklist in dark mode.</b>
</p>

<br>

<p align="center">
  <img src="docs/screenshots/review-light.jpg" alt="The Review tab, with a possible metformin conflict beside the prescription it came from and the quote highlighted" width="100%">
  <br><br>
  <b>Review.</b> A possible conflict beside its source page, with the quote highlighted.
</p>

<br>

<p align="center">
  <img src="docs/screenshots/summary-dark.jpg" alt="The Summary tab in dark mode, with diagnoses, lab results and medications that each link to a numbered source" width="100%">
  <br><br>
  <b>Summary in dark mode.</b> Only verified facts, each linked to its source.
</p>

<br>

<p align="center">
  <img src="docs/screenshots/portal-light.jpg" alt="The Documents page of the patient portal, with a prescription, a lab report and a discharge summary" width="100%">
  <br><br>
  <b>Patient portal.</b> Patients open their own documents and report anything that looks wrong.
</p>

<br>

## Run it

You need Docker with the Compose plugin. Step 4 also needs Python 3.12 or newer.

**1. Choose the model.** By default CareLoop uses a fake model, which needs no API key but finds no facts, so the review, conflict and summary screens stay empty. To see them filled in, copy the sample settings, then set `MODEL_PROVIDER=openai` and `OPENAI_API_KEY` in `.env`. OpenAI bills your key for each document read.

```bash
cp -n .env.example .env
```

**2. Start it** from the repository root, and leave it running:

```bash
docker compose up --build
```

**3. Create the staff accounts.** In a second terminal, choose a password of at least 12 characters:

```bash
export SEED_PASSWORD='choose-a-long-password'
```

```bash
docker compose exec -e SEED_PASSWORD api python -m app.seed
```

**4. Add the synthetic patients.** In the same terminal, this uploads eight patients and their 24 documents, and waits until they are read:

```bash
cd data && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python seed_app.py
```

**5. Sign in** at <http://localhost:8080> with the password from step 3:

| Role | Email |
|---|---|
| Nurse | `nokafor@clinic.example` |
| Clinician | `pnair@clinic.example` |
| Admin | `admin@clinic.example` |
| Patient | `syn-00001@patient.example` to `syn-00008@patient.example` |

To stop CareLoop and **delete its local data**, run this from the repository root. Do it before switching from the fake model to the real one too, because a document that has been read is not read again.

```bash
docker compose down -v
```

If a document stays Queued, check that the `redis` and `worker` containers are running with `docker compose ps`.

## How it works

```mermaid
flowchart LR
    User["Browser"] --> Web["web<br/>nginx and the React app"]
    Web -->|"/api"| API["api<br/>FastAPI"]
    API --> DB[("PostgreSQL<br/>with pgvector")]
    API -->|"queue a document"| Redis[("Redis")]
    Redis --> Worker["worker<br/>RQ"]
    Worker --> DB
    Worker -->|"read, extract, summarize"| Model["OpenAI API"]
    API -->|"search"| Model
```

The API answers at once and leaves slow work to the worker. Model calls happen only on the server, and code checks every answer before it is stored. The browser never sees the API key.

The frontend is React and TypeScript, built with Vite. The backend is Python with FastAPI, SQLAlchemy and RQ.

## Find your way around

| Path | What it holds |
|---|---|
| [`frontend/`](frontend/README.md) | The web app, and how to run and test it on its own |
| [`backend/`](backend/README.md) | The API and worker, and how to run and test them on their own |
| [`data/`](data/README.md) | The synthetic patients and documents, and the scripts that make them |
| [`eval/`](eval/README.md) | The cases that score the AI, and the results |
| [`docs/`](docs/README.md) | The [specs](docs/specs/README.md), [evaluation report](docs/evaluation.md), [threat model](docs/threat-model.md), [deployment guide](docs/deployment.md) and design decisions |
| [`AGENTS.md`](AGENTS.md) | The rules for contributing, for people and coding agents |

To test the whole stack in a separate, temporary copy, run `sh smoke-test.sh`.

## Credits

- [Synthea](https://github.com/synthetichealth/synthea) (The MITRE Corporation, Apache License 2.0) generated the synthetic patients. The documents were made from them.
- The generated documents embed the Bitstream Vera font that ships with reportlab.
- The app was built from the course template, and its deployment follows the course's P3 pattern.
- A physician at VCU Health reviewed the idea and the mock-ups.
- Claude Code (Anthropic) helped write the code and documents.

Built by Devansh Gupta, Rishabh Aggarwal, Samarth Bhargava and Yug Marwaha.
