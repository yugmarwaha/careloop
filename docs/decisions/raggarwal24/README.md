# raggarwal24

Rishabh's decision records. The format is in [`../README.md`](../README.md).

| Record | Decision |
|---|---|
| [`001-audit-log.md`](001-audit-log.md) | One append-only `audit_log`, written in the same commit as each review action, read as a patient's full history by staff and without clinical detail by the admin. |
| [`002-fact-review.md`](002-fact-review.md) | The decision is `facts.status`; `fact_reviews` holds only the latest reviewer, time and note; any decision can replace another, except a repeat; corrections leave no stale derived value. |
| [`003-summary.md`](003-summary.md) | The worker writes summaries, not the API; the citation check also checks numbers; out of date is worked out on read from what the summary was built from; a failed attempt never hides the last good summary. |
| [`004-review-and-summary-screens.md`](004-review-and-summary-screens.md) | The review screen shows the page text the evidence check read, with every quote on it marked; the summary screen numbers citations per page and copies plain text with its sources. |
| [`005-evidence-check.md`](005-evidence-check.md) | The evidence check finds a fact's quote on its cited page in any case and across line breaks, nothing looser; a page with no text leaves its facts Unverified. |
| [`006-summary-evaluation.md`](006-summary-evaluation.md) | Summary cases read facts from the hand labels, review them through the app's own functions, let the real model write, and pass only when every check passes. |
| [`007-numbers-in-summaries.md`](007-numbers-in-summaries.md) | The citation check reads numbers written as words; "once", "twice" and "thrice" count only in a fact; the prompt asks for digits. |
| [`008-checkpoint-split.md`](008-checkpoint-split.md) | Each teammate owns a slice through every layer, split into checkpoints with IDs like `RT7CP3`, ordered by a Needs column, reviewed by a fixed rotation. |
| [`009-end-to-end-test.md`](009-end-to-end-test.md) | The main workflow is tested through the HTTP API and the worker's own steps, with Gemini's recorded answers, in the unit test job; no browser test. |
| [`010-focus-and-announcements.md`](010-focus-and-announcements.md) | After an action that removes its own control, focus moves to where the work continues, and each result is announced in a status region that is always on the page; the browser title names the open tab. |
| [`011-plain-text-by-lint-rule.md`](011-plain-text-by-lint-rule.md) | Text from people, files and the model is never rendered as HTML: an ESLint rule bans every raw-HTML path in the frontend, and a test per screen puts markup in each kind of text. |
| [`012-lost-summary-jobs.md`](012-lost-summary-jobs.md) | A summary attempt still Generating past the job timeout is failed by the next read of the patient's summary, so a dead worker never leaves the Summary tab polling with Generate disabled. |
| [`013-names-in-summaries.md`](013-names-in-summaries.md) | A summary sentence must name each fact it cites, by a distinctive word of any name it goes by, and must not name, whole, any other fact of the patient or known drug. |
| [`014-one-generating-summary.md`](014-one-generating-summary.md) | At most one summary attempt per patient is Generating, enforced by a partial unique index; a request that loses the race gets the same 409 as one that sees the attempt. |
| [`015-patient-portal.md`](015-patient-portal.md) | Give patients a session-bound portal for records, concerns and current clinician-approved summaries. Supersedes `sbhargava24/031`. |
| [`016-no-assert-in-app-code.md`](016-no-assert-in-app-code.md) | App code raises instead of asserting, since `python -O` removes `assert` and the SAST scan flags it; ruff's `S101` enforces it outside the tests. The scan's two frontend findings, "SSRF" in `client.ts` and a non-literal regex in `evidence.ts`, are false positives, with the reasons. |
| [`017-modal-words-are-advice.md`](017-modal-words-are-advice.md) | The modal words ("should", "must", "need to", "have to", "can" and the like) are advice phrases in a patient overview, so an obeyed injection that speaks to the patient ("Your dose should be doubled.") is still dropped. Adds to `sbhargava24/037`. |
| [`018-seeded-portal-accounts.md`](018-seeded-portal-accounts.md) | `seed_app.py` gives each seeded patient a portal account (`<mrn>@patient.example`, the seed password); the demo's current copy has the only active one among the copies, which `next` moves by making the next copy's and deactivating the shown one's; a seed password under 12 characters seeds everything but the portal accounts; a refusal never echoes what was sent. |
| [`019-app-icon.md`](019-app-icon.md) | Every page's browser icon is the CareLoop mark alone, its ring and heartbeat in their light colours, as a transparent PNG (`frontend/public/favicon.png`); the mark's heartbeat on a surface takes `--color-brand-beat`, navy in light mode and white in dark mode. |
