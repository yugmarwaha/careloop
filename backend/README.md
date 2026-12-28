# backend

The CareLoop API and its worker, in Python. The API (FastAPI, `app/main.py`) answers the web app; the worker (RQ, `app/worker.py`) does the slow model work in the background. The frontend lives in `frontend/`.

## How the parts connect

- **PostgreSQL 16 with pgvector** holds everything: users and sessions, patients, documents and their pages, facts and reviews, chunks with their embeddings, conflicts, summaries and the audit log. Uploaded files are kept in `UPLOAD_DIR`.
- **A Redis queue named `documents`** (`app/queue.py`) carries the slow work: reading an uploaded document (its facts, chunks and the patient's conflicts), filling in generic drug names, and writing a summary. The API puts a job on the queue and answers at once; the worker runs it and stores the result, and the screens poll until it is there.
- **Every model call goes through `app/model_client.py`**, from the API (the search embeds the question) or the worker. `MODEL_PROVIDER=mock` swaps in offline fakes, so the app and the tests run with no OpenAI API key.
- **One Docker image** runs both, and `docker-compose.yml` gives each its command. There the API runs the migrations before it starts, and the worker waits for it.
- **The routes sit at the root** (`/auth/login`, `/patients`, ...). nginx in Compose, and `npm run dev` in `frontend/`, serve them under `/api`.

| File | What it is |
|---|---|
| `requirements.txt` | The Python packages for development. CI installs them before it runs the tests. |
| `requirements-runtime.txt` | The packages the app needs to run, which the Docker image installs. `requirements.txt` adds the test tools to it. |
| `pyproject.toml` | Settings for pytest (import path, test folder), mypy (which folders, module names from `backend/`, the pydantic plugin) and ruff, which also refuses `assert` outside the tests (rule `S101`, decision `raggarwal24/016`). |
| `Dockerfile` | One image for the API and the worker; `docker-compose.yml` picks the command. `.dockerignore` leaves out the virtual environment, caches and `evaluation/`. |
| `alembic.ini` | Alembic's settings. The database URL is left empty: `migrations/env.py` takes it from `DATABASE_URL`. |

Read a subfolder's `README.md` before you work in it:

- [`app/`](app/README.md): the application code.
- [`evaluation/`](evaluation/README.md): the evaluation harness that runs `eval/cases.jsonl` against the real model. It is kept out of the Docker image.
- [`migrations/`](migrations/README.md): the Alembic migrations for the PostgreSQL tables.
- [`tests/`](tests/README.md): the unit tests. They need no database and no model credentials.

## Run it

The quickest way to run everything is `docker compose up --build` from the repository root. To run the Python code on your machine instead, you need PostgreSQL 16 with the pgvector extension (plain PostgreSQL fails at the migration that adds document chunks) and Redis 7. For example, in Docker:

```bash
docker run -d --name careloop-db -p 127.0.0.1:5432:5432 -e POSTGRES_USER=careloop -e POSTGRES_DB=careloop -e POSTGRES_HOST_AUTH_METHOD=trust pgvector/pgvector:pg16
docker run -d --name careloop-redis -p 127.0.0.1:6379:6379 redis:7-alpine
```

This database trusts every connection, so it listens on `127.0.0.1` only and the `DATABASE_URL` in `.env.example` sends no password. Keep it to synthetic data on your own machine.

Copy `.env.example` at the repository root to `.env`. `app/config.py` reads it from there, whatever folder you run from. Its values fit the containers above, and `MODEL_PROVIDER=mock` needs no OpenAI API key. Then, from `backend/`, with Python 3.12 or newer:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt ruff
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed
.venv/bin/uvicorn app.main:app --reload
```

In a second terminal, start the worker. Without it, an upload stays Queued. The worker reads `REDIS_URL` from the same settings as the API.

```bash
.venv/bin/python -m app.start_worker
```

`app.seed` adds a synthetic nurse, clinician and admin (emails at `clinic.example`), all with the password in `SEED_PASSWORD`. Running it again adds only missing users. In Docker Compose, run `docker compose exec -e SEED_PASSWORD api python -m app.seed` after the stack is up: `-e` passes the shell's `SEED_PASSWORD` into the running container, which never sees one set after `up`. It makes users only: the synthetic patients and their documents go in through the API with [`data/seed_app.py`](../data/README.md#seed-a-running-app).

Then open `http://localhost:8000/health`, which answers `{"status": "ok"}`. The health check does not need the database. For the screens, run `npm run dev` in `frontend/`.

To call the real model, set `MODEL_PROVIDER=openai` and `OPENAI_API_KEY` in `.env` (see `.env.example`).

## Check it

```bash
.venv/bin/ruff check .
.venv/bin/mypy
.venv/bin/python -m pytest -q
```

CI runs the same checks: ruff and mypy in the `python-lint` job, and pytest with `MODEL_PROVIDER=mock` in `python-tests`, which also runs ruff and the tests in `data/`. On `main` and on branches with an open merge request, the `smoke-test` job also builds the whole stack and reads one document to Done. The end-to-end test of the main workflow, from upload to a cited summary, is `tests/test_main_workflow.py`, which runs with the unit tests.
