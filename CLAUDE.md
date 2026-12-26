Mentis is our CS639 final project: a full-stack AI application for education, built by a team of four. The course's requirements, rubric and handout are not in this public mirror.

The app is CareLoop (`docs/proposal.md`). The stack: React + TypeScript + Vite, Python + FastAPI + Pydantic, PostgreSQL 16 with pgvector, Redis with an RQ worker, an OpenAI model through the OpenAI API (`MODEL_NAME`, default `gpt-6.1-terra`). Every model call goes through the backend or the worker.

Add each build, test, or lint command here in the commit that introduces it.

Backend (run from `backend/`, after `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt ruff`):

- Migrate: `.venv/bin/alembic upgrade head` (needs `DATABASE_URL`, see `.env.example`)
- New migration: `.venv/bin/alembic revision --autogenerate -m "<what changed>"`
- Seed users (one nurse, clinician and admin, needs `SEED_PASSWORD`): `.venv/bin/python -m app.seed`; in Docker Compose: `docker compose exec -e SEED_PASSWORD api python -m app.seed` (`-e` passes it into the running container)
- Run: `.venv/bin/uvicorn app.main:app --reload`
- Run the worker, in a second terminal (needs Redis; without it uploads stay Queued): `.venv/bin/python -m app.start_worker`
- Lint: `.venv/bin/ruff check .`
- Type check: `.venv/bin/mypy`
- Test: `.venv/bin/python -m pytest -q`
- Offline evidence benchmarks: `.venv/bin/python -m evaluation.amount_benchmark` and `.venv/bin/python -m evaluation.evidence_benchmark`
- Re-record the model's answers for the test fixtures (needs `OPENAI_API_KEY` in the root `.env`): `.venv/bin/python -m tests.model_responses.record`, or `--only documents/SYN-00001/lab_report.pdf`

Frontend (run from `frontend/`, after `npm ci`):

- Run: `npm run dev` (proxies `/api` to the backend on port 8000)
- Lint: `npm run lint`
- Type check: `npm run typecheck`
- Test: `npm test`
- Build: `npm run build`

Synthetic data (run from `data/`, after `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt ruff`):

- Rebuild the Synthea extract (needs a Synthea run, see `data/README.md`): `.venv/bin/python extract_synthea.py <synthea-out>/fhir`
- Rebuild the documents and labels: `.venv/bin/python generate.py`
- Rebuild the fairness pairs (after `generate.py` or the extract changes): `.venv/bin/python fairness.py`
- Seed a running app with the 8 patients and 24 documents, through its API, and give each patient a portal account, `syn-0000N@patient.example` with the seed password (after `python -m app.seed`; needs `SEED_PASSWORD`, 12 characters or more for the portal accounts): `BASE_URL=http://localhost:8080/api .venv/bin/python seed_app.py`
- Ready the expo demo's copies of SYN-00006, all read, with only the current one on the staff's lists and with the only active portal account, `demo-NN@patient.example` (after `app.seed`; needs `SEED_PASSWORD`): `BASE_URL=http://localhost:8080/api .venv/bin/python demo.py prepare --count 10`
- Between demo rounds, switch to the next copy and its portal account: `BASE_URL=http://localhost:8080/api .venv/bin/python demo.py next`
- Lint: `.venv/bin/ruff check .`
- Test: `.venv/bin/python -m pytest -q`

Evaluation (from the repository root; needs `EVAL_DATABASE_URL`, see `.env.example`):

- Start the database it uses, on `127.0.0.1:5433`: `docker compose -f docker-compose.yml -f docker-compose.eval.yml up -d db`
- Run every case against the real model and write `eval/results.json` (needs `MODEL_PROVIDER=openai` and `OPENAI_API_KEY`, see `eval/README.md`): `backend/.venv/bin/python eval/run_eval.py`
- Try some cases, or the fake model, without writing it: `backend/.venv/bin/python eval/run_eval.py --only ext01,c02`, `--type conflicts` or `--mock`
- Run the fairness pairs against the real model and write `eval/fairness_results.json`: `backend/.venv/bin/python eval/run_fairness.py`; try it with `--only f02` or `--mock`

Whole stack (from the repository root): `docker compose up --build`, then open `http://localhost:8080`. It needs no `.env`; `docker compose down -v` stops it and deletes its data.

Build the shared API/worker and web images from the root with `sh ci/build-images.sh`. GitLab can reuse protected registry layers as described in `docs/performance/ci-pipeline.md`.

Smoke test (from the root): `sh smoke-test.sh` starts the stack, checks the page, the API and the worker, and stops it. CI runs it on `main` and on branches with an open merge request.

Use synthetic or public data only. The app stores no real personal data.
