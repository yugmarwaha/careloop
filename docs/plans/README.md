# plans

Implementation plans for features the team has agreed to build but not yet built. Each plan names its design record in `../decisions/`, the files it changes, and the tests that prove each task. Move a plan's tasks into `../schedule.md` with owners and checkpoint IDs before work starts.

| File | What it is |
|---|---|
| `patient-build-plan.md` | The patient portal's build, as tasks PP1 to PP15, one commit each: for each, its goal, what to read first, the files and functions to change, the tests, the docs to update in the same commit, and when it is done, with a progress table and a guide to the code for a session starting cold. |
| `patient-portal.md` | The patient portal's design: patients sign in and see their documents, what was read from them (each item Not yet verified or Verified by clinician) and their history, and tell the clinic when something looks wrong (decision `raggarwal24/015`). Its Home page also shows a plain-language patient overview written by Gemini and approved by a clinician. The rules every task follows, the pages and their wording, and the data model and API changes. Built by `patient-build-plan.md`. |
