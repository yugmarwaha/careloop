Any teammate's new session must pick up from the latest state using only the repo, so every change leaves the repo's descriptions true. In the same commit, update each `README.md` the change makes stale (`readme-map.md` says when), `CLAUDE.md` when a command changes, and `.env.example` when an environment variable changes. Record each design decision, with the options you rejected and why, in your NetID's folder in `docs/decisions/`, and read the records for an area before you change it. If that folder's `README.md` has a **Backfill** list, write those records first. Seed data comes from a committed script, and from a fresh clone, `docker compose up` starts the app.

Program strategically, as in Ousterhout's _A Philosophy of Software Design_: working code is the floor, and the goal is a design that makes the next change easy. Spend 10 to 20 percent of each task improving the design around it. When a change is awkward, fix the design that made it awkward, then make the change.

- Build deep modules.
- Hide each design decision, such as the schema, the prompt format, or the model provider, inside one module. When one change forces edits across many files, the decision has leaked: pull it back into one module.
- Prefer one general-purpose path to special cases, and one shared function to copies.
- Give each concept one name across code, API, and docs.
- Comment the why and the interface contract. The code already says the what.
- Mark each tactical shortcut with a `TODO` that links an issue.

Done when every `README.md` the change touches is true, and a fresh session, given only the repo, could understand the change and make the next one.
