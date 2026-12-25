# 008: The evaluation runs in its own PostgreSQL database, `careloop_eval`, recreated each run

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT7CP1

## Context

Every pipeline step the cases exercise reads and writes tables: reading stores facts, the conflict rules compare stored facts, the summary reads accepted facts, and evidence search runs a pgvector query. The evaluation needs a database that behaves like production, starts empty so two runs compare, and can never be confused with the app's own `careloop` data. The Compose `db` service publishes no port, and the run needs the host's Google credentials (ADC) and the documents in `data/`, so it runs on the host, not in a container.

## Decision

- `backend/evaluation/database.py` drops, creates and migrates `careloop_eval` at the start of every run (`prepare`), on the same PostgreSQL 16 with pgvector as the app. It then points the process's `DATABASE_URL` at it, so the migrations and every part of `app` the run calls use it and nothing else.
- `EVAL_DATABASE_URL` names it. The run refuses to start unless the database is exactly `careloop_eval` and the URL has no query parameters, because psycopg takes `?dbname=` over the path. The DROP names the constant, not the URL's database. A test covers each refusal.
- `docker-compose.eval.yml`, for development only, publishes the Compose database on `127.0.0.1:5433`, and `.env.example` gives the matching URL.
- Unit tests never call `prepare`: they use SQLite in memory, like the rest of the backend tests.

## Rejected

- **SQLite in memory for the run.** No setup, but it cannot run pgvector search, and it differs from production in JSONB, enums and locking.
- **The app's `careloop` database, with each case's patient deleted afterwards.** One bad cleanup, or a run pointed at the server, mixes evaluation patients into real use.
- **One transaction per case, rolled back.** The reading and summary jobs commit, so this needs savepoint tricks. It also leaves nothing to inspect after a run.
- **Run in a container on the Compose network.** It needs no published port, but the container needs the host's ADC credentials and `data/` mounted in, which is more to set up than one loopback port.
- **Publish the port in `docker-compose.yml`.** Every `docker compose up`, including on the VM, would then expose the database.
- **Port 5432.** It clashes with a PostgreSQL already running on a laptop.

## Consequences

A run starts from an empty, migrated database every time, and what it wrote stays in `careloop_eval` to inspect until the next run. A new migration reaches the evaluation automatically. The run needs Docker and the override file, and the Compose user must be allowed to create databases (the image's `POSTGRES_USER` is).
