# ymarwaha

Yug's decision records. The format is in [`../README.md`](../README.md).

| Record | Decision |
|---|---|
| [`001-model-client.md`](001-model-client.md) | One module calls Gemini; only temporary failures are retried; a fake model for tests. |
| [`002-gemini-model.md`](002-gemini-model.md) | Superseded by `039`. Was: Gemini 3.5 Flash-Lite, because Gemini 2.5 Flash is retired. |
| [`003-vm-identity.md`](003-vm-identity.md) | Reuse the `qna-ymarwaha` project; the VM signs in as a service account that can only call Vertex AI (the Vertex AI part superseded by `039`). |
| [`004-fact-schema.md`](004-fact-schema.md) | One flat `Fact` shape; Gemini's values kept beside the correction; values as written, compared in code. |
| [`005-facts-table.md`](005-facts-table.md) | `facts` columns follow `Fact`; the database checks that a fact's patient matches its document. |
| [`006-worker.md`](006-worker.md) | The worker claims a document atomically and always ends it as Done or Failed, with plain words. |
| [`007-branches.md`](007-branches.md) | Several of one person's checkpoints per branch; branches stack on unmerged branches. |
| [`008-smoke-test-and-ci.md`](008-smoke-test-and-ci.md) | One smoke-test script for laptop and CI, run only on `main` and open MRs; package caches in CI. |
| [`009-document-api.md`](009-document-api.md) | Uploads are judged by their first bytes, stored under random names, and capped at 50 per user per 24 hours. |
| [`010-document-status-polling.md`](010-document-status-polling.md) | The Documents tab reloads every 2 seconds while a document is moving; one workspace frame holds every patient tab. |
| [`011-timeline.md`](011-timeline.md) | The timeline is one entry per document from the same accepted facts as the summary; waiting facts are counted, not shown. |
| [`012-faster-pipeline.md`](012-faster-pipeline.md) | One pipeline per push, every job at once, and uv instead of a package cache that never worked. |
| [`013-reading.md`](013-reading.md) | Reading stores every fact, checked; a failing fact is Unverified with its problems; PDF text from pypdf. |
| [`014-extraction-eval-cases.md`](014-extraction-eval-cases.md) | Five extraction cases copy their documents' hand labels; a CI test keeps them equal to `labels.json`. |
| [`015-extraction-scoring.md`](015-extraction-scoring.md) | Extraction is scored per field over every fact, routes by meaning; a security case needs precision 1. |
| [`016-ci-retries.md`](016-ci-retries.md) | CI retries the clone and runner failures, never a failed lint, type check or test. |
| [`017-fewer-jobs-and-cancel-old-pipelines.md`](017-fewer-jobs-and-cancel-old-pipelines.md) | A new push cancels the branch's older pipeline; frontend lint and type check share a job, as do backend and data tests. |
| [`018-unfold-checkpoints.md`](018-unfold-checkpoints.md) | Each checkpoint folded on Nov 24 has its own row again, with its original ID; video assembly stays with Rishabh. |
| [`019-contradiction-check.md`](019-contradiction-check.md) | C5: one call per document about related facts that `search` finds in the patient's other documents; checked by `check_contradiction`; asked before the patient lock, stored after detection. |
| [`020-colour-meanings.md`](020-colour-meanings.md) | One meaning per hue: violet AI, green human, amber caution, red patient harm (C1 to C3 only), blue system, grey inert. |
| [`021-dismiss-note-and-reopen.md`](021-dismiss-note-and-reopen.md) | Dismissing a conflict needs a note like resolving; a clinician reopens a decided one with a note, back to open with no decision on the row, the history kept in the audit log; detection and its locks unchanged. |
| [`022-confirm-unverified-approval.md`](022-confirm-unverified-approval.md) | Approving an Unverified fact needs `acknowledge_unverified`, enforced in `fact_review.approve` (422 without it) and recorded in the audit entry; the screen asks in the row first; no confidence threshold. |
| [`023-failed-documents-everywhere.md`](023-failed-documents-everywhere.md) | The patient list counts Failed documents with a link to Documents; every workspace tab shows a notice; the heading reloads while a document is being read. |
| [`024-fact-review-redesign.md`](024-fact-review-redesign.md) | Review one fact beside its source, with scoped shortcuts and undo. |
| [`025-conflict-comparison.md`](025-conflict-comparison.md) | Compare conflicting fields and source quotes side by side, with high-risk conflicts first. |
| [`026-patient-header-and-work-counts.md`](026-patient-header-and-work-counts.md) | Use the same work counts in the patient list, chart header and tab badges. |
| [`027-redesign-research.md`](027-redesign-research.md) | Proposed design references for patient identity, allergies, doses and alerts. |
| [`028-course-length-in-frequency.md`](028-course-length-in-frequency.md) | `parse_frequency` drops a course length ("three times daily for 10 days"), so C1 compares the frequency; the prompt is unchanged. |
| [`029-sign-in-card.md`](029-sign-in-card.md) | A centred sign-in card confirms success on both fields and gives one accessible error for the pair. |
| [`030-brand-mark.md`](030-brand-mark.md) | A shared ring-and-heartbeat mark and two-colour wordmark replace the generic arc and environment tag. |
| [`031-app-in-the-sign-in-look.md`](031-app-in-the-sign-in-look.md) | Shared surfaces, buttons and accessible account controls carry the sign-in design into the app. |
| [`032-collapsible-rail.md`](032-collapsible-rail.md) | Remember rail expansion, preserve named links at both widths and make whole patient rows visibly clickable. |
| [`033-rail-patients-and-square-page-edge.md`](033-rail-patients-and-square-page-edge.md) | The expanded staff rail lists assigned patients with neutral work counts and a separate disclosure. |
| [`034-calm-patient-workspace.md`](034-calm-patient-workspace.md) | Keep allergies visible, work counts on tabs, uploads inline and fact review alongside its sources. |
| [`035-rail-only-chrome-and-patient-search.md`](035-rail-only-chrome-and-patient-search.md) | Move the brand and toggle into the rail, search assigned patients locally and group account controls. |
| [`036-calm-patient-list.md`](036-calm-patient-list.md) | Prioritise work by role, combine search with filters and group nonzero counts in one sortable column. |
| [`037-blue-and-near-black-accents.md`](037-blue-and-near-black-accents.md) | Use blue for interaction, near-black for primary controls and violet with a dashed edge for AI output. |
| [`038-longer-test-wait.md`](038-longer-test-wait.md) | Frontend tests wait up to 10 seconds (`asyncUtilTimeout`), with 30 seconds per test, after the heavier redesigned shell made a 125 ms lookup time out at 5 s on CI; supersedes the numbers in `sbhargava24/018`. |
| [`039-openai-provider.md`](039-openai-provider.md) | The OpenAI API replaces Gemini on Vertex AI: `OpenAIBackend` behind the same `ModelClient`, strict JSON-schema answers from `gpt-6.1-terra`, `text-embedding-3-small` cut to 768 numbers, the key in `.env` as `OPENAI_API_KEY`. Supersedes `002`, `sbhargava24/017` and the Vertex AI parts of `001` and `003`. |
| [`040-clinical-workstation-redesign.md`](040-clinical-workstation-redesign.md) | The UI redesigned as a clinical workstation: grey surfaces, a navy sidebar, one clinical blue for action, safety colours for meaning only, a full-bleed chart banner, far fewer words, and pictures drawn in code (mark, sign-in, empty states). |
| [`041-reading-prompt-for-openai.md`](041-reading-prompt-for-openai.md) | The reading prompt for the OpenAI model (`extract-v6`): no-allergy statements are not allergies (code drops them too), a passing reason is not a lab result, and a lab report's collection date dates the document and its results. |
| [`042-name-must-be-in-the-quote.md`](042-name-must-be-in-the-quote.md) | A fact whose name is not in its own quote is stored Unverified, after a garbled name passed the evidence check with a correct quote. |
