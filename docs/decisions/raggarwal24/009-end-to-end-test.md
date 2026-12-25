# 009: Test the main workflow end to end through the API, with recorded Gemini answers

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** RT5CP2

## Context
The unit tests cover each module (99% of `backend/app`), and `smoke-test.sh` starts the real stack and reads one blank PDF to Done. Nothing checked that the steps fit together: that a fact the worker stores can be reviewed, that the review decides what the summary may say, and that the timeline, the search and the audit log agree with it. The checkpoint asks for that test to pass in CI with the fake model. With `MODEL_PROVIDER=mock`, the running app's fake answers `{}`, so a document reads to no facts and nothing after the upload can be tested.

## Decision
- `backend/tests/test_main_workflow.py` signs in the three seed users through `/auth/login` and drives the whole workflow through the HTTP API with their cookies: the nurse creates a patient, the admin assigns the clinician, the nurse uploads `SYN-00002`'s discharge summary, the clinician approves, corrects and rejects facts and asks for a summary, and the test then reads the summary, the timeline, the evidence search and the audit log. A second upload must make the summary out of date, and logging out must end the session.
- The worker's own steps run where the API would queue a job: `worker.run_reading` with `worker.read_step`, and `summary.run_writing`. Only the queue is replaced.
- Gemini is `FakeBackend` replaying its recorded answer for the document (`tests/model_responses/`), so the facts are the ones the real model found, and a scripted summary answer that cites a rejected fact and states a pre-correction dose, which the citation check must drop.
- It runs in the `python-tests` job with the other backend tests, on SQLite.

## Rejected
- **A browser test (Playwright) against the Docker Compose stack.** It would need a way to make the running app's fake model return facts, which the app does not have and should not ship, and a job that runs a browser beside Docker-in-Docker, where bind mounts do not reach the job's files. It would also be the slowest job and the one most likely to fail for reasons outside our code. The screens' behaviour is covered by each page's Vitest file against a fake backend.
- **Extending `smoke-test.sh` to the whole workflow.** Same problem: the mock app reads no facts. The smoke test stays the check that the real processes (PostgreSQL, Redis, the RQ worker, nginx) start and talk to each other.
- **A scripted perfect answer from the hand labels (`perfect()`)** instead of the recording. The recording is what Gemini really said, Unverified facts and all, so the test exercises the evidence check on a real answer.

## Consequences
A change that breaks how two steps fit together (a status the summary query no longer reads, a timeline that shows rejected facts, a correction the audit log loses) fails one test that names the step. The test does not cover the browser, the real queue or PostgreSQL-only SQL; the smoke test and `test_search.py`'s SQL check cover those. Whoever re-records `SYN-00002` must keep the four facts the test names (two diagnoses, Glucophage XR, grass pollen) and the count of 12, or update the test.
