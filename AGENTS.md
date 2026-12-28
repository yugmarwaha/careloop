# CareLoop

- Use only synthetic or public data. Never store real patient information.
- Route model calls through `backend/app/model_client.py` from the API or worker. Keep credentials server-side.
- Only clinician-approved or corrected facts belong in patient summaries.

## Workflow

- Use the ChatGPT in-app browser for CareLoop. Do not launch separate Chrome or Chromium instances locally, including automated browser tests, unless the user explicitly requests them. Leave standalone browser tests to CI.

- Use short, descriptive, lowercase kebab-case branch names such as `redesign-sign-in`. Never include “codex” in any casing. After confirming all changes on a work branch have merged into `main`, delete the branch both locally and on GitHub.
- After design review, close temporary preview tabs, stop their dedicated servers and delete disposable prototype files unless the user asks to keep them.
- Show each option visually in context before asking the user to choose, using a diagram or comparison table for nonvisual decisions.
- For frontend work, use [Emil’s local skills](docs/design-skills.md) for the relevant stage, including design engineering during implementation and stress testing before review.
- Agree on the design before coding. Use at most three concurrent subagents. Parallelize independent implementation tasks with subagents suited to their complexity, and plan the next screen while they work.
- Review interactive screens in their idle, focus, browser autofill (where applicable), loading, success, validation, failure and retry states. Capture brief states with controlled browser tests.
- Shift left on every bug fix. Identify the root cause, reproduce the bug with a failing regression test, fix it, show the same test failing before and passing after, and check related states for similar issues.
- After implementation, use one independent verifier for behavior and tests. Fix and retest findings before one independent judge reviews the result against the agreed design. Address and retest the judge’s findings too.

## READMEs

- The root `README.md` is for people: what CareLoop is and how to run it. Keep agent rules, file lists and design detail out of it.
- Every other `README.md` is for agents: a short map of its folder. Read it before working there, then open only the files you need.
- In the same commit as a change, update the README of every folder where you add, rename, move, delete or repurpose a file. A new folder gets a README and a link from its parent's.
- Update the root README when a change affects setup, commands, ports, environment variables, seeded accounts, the main workflow or the stack.
- Describe only how things are now. Keep each fact in one place and link to it, and leave history to Git and `docs/decisions/`.
- Before proposing a commit, run `git grep` for every name, path and command you renamed or removed, fix what is out of date, and run any command you changed. The independent verifier repeats this check.

## Commits

- Commit each working logical change with its tests and relevant README updates. Keep each commit green.
- Show the files and message before each commit. Each commit needs its own approval unless the user already requested that change be committed.
- Use a single imperative line under 72 characters with no body. Push only on explicit approval for that push. Merge into main through a merge request.

## Local development

Run `docker compose up --build` from the root and open http://localhost:8080. If uploads stay queued, check Redis and the RQ worker.

For frontend work, use http://localhost:5173 for live changes. With Docker running, start Vite from `frontend/` using `API_URL=http://localhost:8080/api npm run dev`. Keep port 8080 as the last built reference until a rebuild is needed.

| Directory | Checks |
| --- | --- |
| [frontend](frontend/README.md) | `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:browser`, `npm run build` |
| [backend](backend/README.md) | `.venv/bin/ruff check .`, `.venv/bin/mypy`, `.venv/bin/python -m pytest -q` |
| [data](data/README.md) | `.venv/bin/ruff check .`, `.venv/bin/python -m pytest -q` |
| Repository root | `sh smoke-test.sh` runs the full stack in a separate Compose project by default. |

Keep build and check commands current when changing them. See [evaluation](eval/README.md) for model runs and [design skills](docs/design-skills.md) for UI work.
