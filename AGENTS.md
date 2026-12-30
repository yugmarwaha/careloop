# CareLoop

- Use only synthetic or public data. Never store real patient information.
- Route model calls through `backend/app/model_client.py` from the API or worker. Keep credentials server-side.
- Only clinician-approved or corrected facts belong in patient summaries.

## Workflow

- Use the ChatGPT in-app browser for CareLoop. Do not launch separate Chrome or Chromium instances locally, including automated browser tests, unless the user explicitly requests them. Leave standalone browser tests to CI.

- Use short, descriptive, lowercase kebab-case branch names such as `redesign-sign-in`. Never include “codex” in any casing. After confirming all changes on a work branch have merged into `main`, delete the branch locally, and on GitHub if it was pushed.
- After design review, close temporary preview tabs, stop their dedicated servers and delete disposable prototype files unless the user asks to keep them.
- Show each option visually in context before asking the user to choose, using a diagram or comparison table for nonvisual decisions.
- For frontend work, use [Emil’s local skills](docs/design-skills.md) for the relevant stage, including design engineering during implementation and stress testing before review.
- Agree on the design before coding. Use at most three concurrent subagents. Parallelize independent implementation tasks with subagents suited to their complexity, and plan the next screen while they work.
- Review interactive screens in their idle, focus, open (every menu, dropdown and dialog, which must not cover the control that opened it, except a modal dialog), browser autofill (where applicable), loading, success, validation, failure and retry states. Capture brief states with controlled browser tests.
- Treat “move left” and “shift left” as requests to prevent a repeat of the mistake. For every bug, ask what could have caught it before the user did. Identify the root cause, add that check, show it failing without the fix and passing with it, and check related states.
- Fix the cause for every screen, including ones not built yet. When a bug could happen elsewhere, search for the same cause first, then fix it once in the shared layer (shell, token, shared component or state) so new screens cannot repeat it. Write the automated test for that shared layer, not one per screen.
- Keep everything still unless the user acts on it. Opening, closing, loading, hovering, selecting, sorting or refreshing one thing must not move, resize, reflow or close anything else. The exceptions are content below something the user expands, an edge they drag, and the page sliding as one piece with the sidebar. Open state belongs to the user: only they close what they opened.
- Show content at its full length and let the page scroll. Add a scroll box inside a page only when it keeps something the user is working on in view, or for a list that can grow without limit, and make it as tall as the window allows.
- Use the shared `Button`, `Select`, `DateInput` and `Field` for every control. A control never changes size with its content, and controls side by side have the same height. Measure this through real clicks, because a value set by script is measured before the label redraws.
- Before calling UI work done, use every control that changes state on each affected screen, at widths of 900, 1060, 1280 and 1440 px, and compare element positions before and after in numbers. Looking at one width is not a check.
- For shared UI changes, compare all affected workspaces at matching browser zoom and viewport sizes. Check default and saved preferences. Test that persistent controls stay put across state changes, including [sidebar resizing](docs/design/shared.md#rail), before review.
- After implementation, use one independent verifier for behavior and tests. Fix and retest findings before one independent judge reviews the result against the agreed design. Address and retest the judge’s findings too.

## Specs and decisions

- `docs/specs/` says what CareLoop does now, one file per area. Read only the one for your area. `docs/decisions/` says why a big choice was made and what was rejected.
- Before building a feature or changing how one behaves, update its spec or write `docs/specs/<feature>.md`, and agree on it with the user. Update it in the same commit as the code.
- Record a decision only when the choice is hard to reverse, shapes several areas, affects security, privacy or clinical safety, or rejects an option someone is likely to suggest again. Layout, wording and color never need one. See [when to write which](docs/specs/README.md#spec-or-decision).
- Tell the user which one you are making, before you write it, in one line:
  - "**Spec:** `docs/specs/<file>.md`, because <what will behave differently>."
  - "**Decision:** <the choice>, over <what is rejected>, because <why>." Wait for the user's agreement before recording it.
  - "**No spec or decision needed:** <why>." Say this for a change in code that needs neither.
- End the reply by listing any spec or decision file you added or changed.

## READMEs

- The root `README.md` is for people: what CareLoop is and how to run it. Keep agent rules, file lists and design detail out of it.
- Every other `README.md` is for agents: a short map of its folder. Read it before working there, then open only the files you need.
- In the same commit as a change, update the README of every folder where you add, rename, move, delete or repurpose a file. A new folder gets a README and a link from its parent's.
- Update the root README when a change affects setup, commands, ports, environment variables, seeded accounts, the main workflow or the stack.
- Describe only how things are now. Keep each fact in one place and link to it, and leave history to Git and `docs/decisions/`.
- Before committing, run `git grep` for every name, path and command you renamed or removed, fix what is out of date, and run any command you changed. The independent verifier repeats this check.

## Commits

- Commit each working logical change with its tests, spec and README updates. Keep each commit green.
- Commit finished, verified work without asking. Then tell the user the files and the message.
- Commit only files you changed for the task. Ask first if a file also holds someone else's changes.
- Write each commit so that a person or an AI tool can rebuild the work from `git log` alone: what was done, where, and what is left. One change per commit. Use an imperative title under 72 characters, a blank line, then these lines, leaving out any with nothing to say:

  ```text
  What: what behaves differently now
  Where: the screens, components or files that matter
  Why: the request or cause, and what was rejected
  Checked: the tests and measurements that passed, and what was not run
  Next: what is unfinished
  ```

- Push only on explicit approval for that push. This is a personal project, so merge finished, verified branches into `main` locally, without a pull request.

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
