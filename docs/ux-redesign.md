# CareLoop UX redesign

This document plans a redesign of the CareLoop frontend. It covers who uses the app, what they do, the design system, the components to build, the build order, and the usability metrics that show whether the redesign works. It builds on `frontend/src/styles/tokens.css`, the shared components in `frontend/src/components/`, and the checks in `docs/accessibility.md`, and it replaces none of them.

The design goal: CareLoop's AI is an assistant whose every claim can be checked, never an authority. A glance must tell AI output from human decisions, and real risk from routine.

## Where this stands

The first round of this plan is built and on `main` once its merge request lands: the tokens, `StatusLabel` tones, `SourceViewer`, `FactCard`, `ReviewActionBar` with undo, `ConflictComparison`, `PatientHeader`, `DocumentPipeline`, `CitationChip`, `AuditTrailStrip` and `StateMessage`, wired into every screen.

A second direction replaces this document's look: the "clinical command center" in [`mockups/redesign/`](mockups/redesign/README.md). Its brief, proposal and HTML mock-ups set a dark navigation rail, an EHR-style patient banner with an allergy band, dense tables, IBM Plex self-hosted through `@fontsource`, a teal accent, and slate blue for AI-suggested content in place of violet. Samarth builds it. Where the two documents disagree on look, the proposal wins. The personas, workflows and metrics below still hold.

Open questions for the build, from `mockups/redesign/proposal.md`:

- Whether the Approve button becomes **Verify**, which changes tested names.
- Whether `GET /patients/{id}` gains an allergy list for the banner (Devansh's API), or the workspace reads allergies from the facts endpoint.
- Whether unreviewed AI-suggested allergies show in the red band, marked "not yet verified".
- Whether patients get separate family and given name fields, for the NIST "KIEHN, Dominique" order.
- Whether the quote highlight stays yellow or uses the AI slate tint.
- Whether the patient list sorts by name or by waiting work.
- Whether **Remove** access on the Admin page needs a confirmation.

## Who uses CareLoop

Each persona maps to one role in `docs/spec.md` (Roles and access control). The covering clinician is an assumption, since the docs don't name that persona.

| Persona | Role | Goal | What they fear getting wrong | What they need to trust the app |
|---|---|---|---|---|
| Maria, intake nurse | `nurse` | Get every outside record in before the visit, then move on | Uploading to the wrong patient. Missing a Failed document, so the clinician reviews an incomplete record. | Plain status words. Failure messages that say the file is saved and what to do next. |
| Dr. Nair, reviewing physician | `clinician` | Spend less time on documentation. The VCU physician said a tool helps "only if it saves that time without adding steps" (`docs/proposal.md`). | Approving a wrong dose or unit, such as 50 mcg read as 50 mg. Missing an allergy conflict. Pasting a summary with a made-up number into the chart. | The quote highlighted on its page. Plain reasons when a fact is Unverified. Citations that open the source page. |
| Sam, clinic admin | `admin` | Give new staff the right patients fast, and remove access the day someone leaves | Giving the wrong clinician access to a patient | Confirmation that a change took effect |
| Dr. Okoye, covering clinician | `clinician` | Understand what a colleague already decided and why, then finish only the rest | Trusting a colleague's wrong approval | Who decided each item, when, and their note |

## What each persona does

The markers show the highest patient-safety risk (risk) and the highest friction (friction).

**Nurse: intake.**

1. Sign in, then open a patient from the list or create one.
2. Upload a PDF, PNG or JPG of up to 10 MB. Risk: nothing confirms the patient at upload.
3. Watch the document go from Queued to Reading to Done, or to Failed.
4. On Failed, read the reason and press **Retry**. Friction: once she leaves the Documents tab, nothing tells her a document failed. A fix for this is in progress.

**Clinician: fact review.**

1. Open the patient. The Facts tab opens on the first fact that waits for review.
2. Read the fact beside its source page, with the quote highlighted.
3. Approve, correct or reject it. Risk: approving an Unverified fact takes one click today. A fix that adds a confirm step is in progress. Friction: every fact needs its own decision, by design.

**Clinician: conflicts.**

1. Open the Possible conflicts tab and read both sources side by side.
2. Resolve with a note, or dismiss. Risk: dismissing needs no note and is final today, so a real allergy conflict can disappear without a reason. A fix that requires a note and adds Reopen is in progress.

**Clinician: summary.**

1. Generate the summary, then read each sentence with its citations.
2. Copy it to the clinic note or print it. Risk: the number check can't catch a wrong word, such as "stopped" for "started".
3. After a new upload, the summary is out of date and the loop repeats. Friction: the whole loop runs again.

**Admin.** Add or deactivate users, then grant or remove patient access. Risk: two patients with similar names.

**Covering clinician.** Use the patient list counts, the timeline, and the decision rows to see what is left. Friction: `GET /patients/{id}/audit` exists, but no screen shows a patient's history.

## What looks generic today

1. **One colour means two things.** Green marks a document the AI finished (`DocumentsPage.tsx`) and a fact a person approved (`FactReviewPage.tsx`). Reading is not confirming.
2. **Red is everywhere.** Unverified facts, Failed documents, every open-conflict count, and four of the five conflict rules all use the same red. A missing unit looks like a penicillin allergy conflict.
3. **AI and human content look the same.** A fact's value looks the same whether the model proposed it or a clinician confirmed it. Summary sentences carry no AI mark.
4. **The selected row uses the warning colour** (`.fact-table__row.is-selected` in `FactReviewPage.css`).
5. **Confidence shows false precision.** "AI confidence 0.97" sits on every fact, though the model's own estimate is uncalibrated.
6. **The hierarchy is weak.** `--text-h2` is 16 px, the same as body text, and every region is the same white card.
7. **Quotes and numbers are hard to read.** Quotes are italic, which hurts dose legibility, and figures are proportional, so "500 mg" and "1000 mg" don't line up.
8. **The patient context is thin.** The tabs carry no counts, though the mock-ups show them and `Patient` already has `waiting_count` and `open_conflict_count`.
9. **Approve repeats on every row**, which invites rubber-stamping. There are no shortcuts and no undo.
10. **Conflicts hide the difference.** The field that differs, such as 500 against 1000 mg, isn't marked.
11. **Citations open a new tab**, so a claim and its quote are never seen together.
12. **The audit trail is hidden.** `api/client.ts` has no call for `GET /patients/{id}/audit`.
13. **Loading and empty states are bare** "Loading…" sentences on each page.
14. **Disabled buttons may fail contrast**, because `.button:disabled` uses `opacity: 0.6`, and nothing tests it.

## Colour: one meaning per hue

The surface is calm and neutral, like paper and ink. Colour appears only where it carries meaning:

| Hue | Meaning |
|---|---|
| Violet | The model wrote this, and nobody has confirmed it. |
| Green | A named person confirmed this. |
| Amber | Look before you trust. |
| Red | A patient could be harmed. This is the only red in the app. |
| Blue | Navigation and system activity. |

Every state also has a glyph (`aria-hidden`) and a word, so colour never carries meaning alone (WCAG 1.4.1).

**Light theme tokens.** Ratios are text on its own background, from the WCAG 2.1 relative-luminance formula. Border ratios are against white (WCAG 1.4.11).

| Token | Hex | Ratio |
|---|---|---|
| `--color-ink` on `--color-surface` | #1b2430 on #ffffff | 15.65 |
| ink on `--color-page` | #f4f5f2 | 14.30 |
| `--color-ink-muted` | #4f5b66 | 6.95 on white, 6.35 on page |
| `--color-accent` | #1f4e8c | 8.31 with white either way |
| `--color-ai-text` / `-bg` / `-border` | #5b3fa0 / #f4f1fb / #8e78c9 | 7.07, border 3.70 |
| `--color-human-*` | #1a6447 / #eaf5ef / #5f9e82 | 6.36, border 3.13 |
| `--color-caution-*` | #7a4500 / #fff3e0 / #c9862e | 7.15, border 3.03 |
| `--color-risk-*` | #9b1424 / #fdecee / #cf5b67 | 7.31, border 3.93 |
| `--color-info-*` | #1e4f7a / #eaf2fa / #6b95bf | 7.57, border 3.15 |
| `--color-neutral-*` | #3d4752 / #eef0f2 / #8c959f | 8.27, border 3.04 |
| `--color-quote-ink` on `--color-quote-bg` | #2b2f36 on #f8f7f3 | 12.54 |
| ink on `--color-selected-row` | #eef3fa | 14.04 |

**Dark theme.**

| Pair | Text on background | Ratio |
|---|---|---|
| Ink on page | #e6e9ed on #14181d | 14.64 |
| Muted on page | #a7b0ba on #14181d | 8.12 |
| AI | #c7b6f5 on #241d38 | 8.75 |
| Human | #8fd4b2 on #14281f | 9.04 |
| Caution | #f2c078 on #2e2210 | 9.31 |
| Risk | #ff9aa5 on #341418 | 8.27 |
| Link | #8db8f0 on #1c2229 | 7.82 |

**States.**

| State | Tone | Glyph and word |
|---|---|---|
| Fact Pending | AI | ◇ "AI · Pending review", dashed left edge |
| Fact Unverified | Caution | △ "AI · Check failed", with the reasons |
| Fact Approved | Human | ✓ "Approved by P. Nair", solid left edge |
| Fact Corrected | Human | ✎ "Corrected by P. Nair", the AI value struck through |
| Fact Rejected | Neutral | ✕ "Rejected" |
| Conflict C1 (dose, frequency or route differs), C2 (allergy and medication), C3 (stopped drug listed as active) | Risk | ◆ "High risk" |
| Conflict C5 (contradiction the model found) | Caution | ▲ "Check" |
| Conflict C4 (missing information) | Neutral | ○ "Missing info" |
| Conflict Resolved | Human | ✓ "Resolved" |
| Conflict Dismissed | Neutral | ⊘ "Dismissed", with **Reopen** |
| Document Queued | Neutral | ○ "Queued" |
| Document Reading | Info | ◐ "Reading" |
| Document Done | Neutral | ● "Done · 9 facts". Not green, because reading isn't confirming. |
| Document Failed | Caution | △ "Failed", with **Retry**. Not red, because the file is saved and the read can be retried. |

C1 is high risk because a tenfold dose error can harm a patient as surely as an allergy conflict. C5 stays at caution because the model, not a rule, found it.

## Typography

- **Interface:** the system sans stack, which needs no network fetch on the VM.
- **Quotes and page text:** Source Serif 4 from Google Fonts, falling back to Georgia. Set upright, never italic, at 16 px on `--color-quote-bg`.
- **Scale:** 14, 16, 18, 20, 24 and 30 px. 14 px is the smallest text anywhere, body is 16 px, a fact's value is 20 px, and the patient name is 24 px.
- **Numbers:** doses, lab values, MRNs, dates and counts use `font-variant-numeric: tabular-nums lining-nums`. The unit follows in muted text ("**500** mg"), so the magnitude reads first.
- **Provenance:** a 14 px sans line above each quote, such as "discharge_lakeview_0914.pdf · p. 2".

## Space and layout

- **Spacing:** a 4 px base, giving 4, 8, 12, 16, 24, 32 and 48 px.
- **Grid:** 12 columns at 1200 px and wider, with 24 px gutters. Fact review splits 7 columns for the fact list and 5 for a sticky source viewer. Conflicts split 6 and 6. Below 768 px, everything stacks.
- **Density:** `data-density="comfortable"` or `"compact"` on `<html>` changes padding only, never text size.
- **Order:** the fact list comes first, in the DOM and on the left, because it is the task and the source is its evidence.

## Components to build

Each component goes in `frontend/src/components/` with a test, an export in `index.ts`, and a row in its `README.md`.

| Component | Replaces or changes | What it does |
|---|---|---|
| `StatusLabel`, extended | `components/StatusLabel.tsx` | Adds the tones `ai`, `human`, `caution`, `risk`, `info` and `neutral`, each with a glyph and a word |
| `PatientHeader` | `PageHeading` in `PatientWorkspace.tsx` | The patient's identity and a work strip: facts to review, open conflicts, failed documents, and the summary status. Each item links to its tab. The tab badges come from `TabNav`'s `badge` prop. |
| `FactCard` | `FactRow` in `FactReviewPage.tsx` | One fact with its value, status, quote box, failed checks, reviewer, and confidence shown only when it is low |
| `SourceViewer` | `SourcePage` in `FactReviewPage.tsx` | The page text with the quote highlighted, page controls, **Jump to quote** and **Open original**. Conflicts reuses it. |
| `ConflictComparison` | `ConflictCard` in `ConflictsPage.tsx` | A severity bar, two aligned sources with the differing fields marked, a required note for both Resolve and Dismiss, and **Reopen** on decided cards |
| `DocumentPipeline` | The status cell in `DocumentsPage.tsx` | Queued, Reading, then Done or Failed as an ordered list of steps |
| `CitationChip` | The `<sup>` links in `SummaryPage.tsx` | A chip that opens a popover with the cited facts and their quotes, so the claim and its source stay on one screen |
| `ReviewActionBar` | The per-row actions in `FactReviewPage.tsx` | One sticky bar for the selected fact: Approve, Correct, Reject, shortcut keys and an undo toast. Approve on an Unverified fact opens an inline confirm that lists the failed checks, and no shortcut skips it. |
| `AuditTrailStrip` | New, plus `api.patientAudit` in `api/client.ts` | The history of a fact or conflict: who extracted, checked, approved, dismissed or reopened it |
| `StateMessage` | The "Loading…" paragraphs on every page | Loading skeletons, empty states with a next step, and errors with **Try again** |
| `Button`, fixed | `.button:disabled` in `components.css` | Disabled style uses neutral colours instead of opacity, and the pair joins `tokens.test.ts` |

## Build order

Each step is one merge request that leaves the app working.

1. **Tokens.** Add the new tokens beside the old ones, with the old names as aliases, and add every new pair to `tokens.test.ts`. Fix the disabled button.
2. **Semantic StatusLabel.** Add the new tones, then remap the status maps on every page, including the conflict severity tiers.
3. **Typography and quotes.** Tabular figures, the heading scale, upright serif quotes, a non-amber selected row, and confidence shown only when low.
4. **StateMessage** on every page.
5. **PatientHeader** with the tab badges and the Failed signal.
6. **SourceViewer.** First move `SourcePage` out unchanged, with its tests passing, then add page jump.
7. **FactCard**, with the fact list moved first.
8. **ReviewActionBar.** Remove the per-row actions and keep the Unverified confirm step, then add the shortcuts.
9. **AuditTrailStrip** on facts and conflicts.
10. **ConflictComparison**, with field differences, the mini source viewer and Reopen.
11. **DocumentPipeline.**
12. **CitationChip** and the summary's AI marking. The copy and print output stay identical.
13. **Undo.** Add `POST /facts/{id}/reopen` and its audit action on the backend, then wire up the toast.
14. **Density modes, the dark theme, and the move from table rows to articles.** Drop the old token aliases once nothing uses them.

**Checks after every step.** Don't merge on any failure.

- From `frontend/`: `npm test`, which includes the token contrast test, `npm run typecheck`, `npm run lint`, and `npm run build`.
- From `backend/`: `.venv/bin/python -m pytest -q tests/test_main_workflow.py` for the end-to-end workflow. Run the full test suite, `ruff` and `mypy` when a step touches the backend.
- From the root: `sh smoke-test.sh`.
- By hand, as each seeded role on `docker compose up --build`: the `docs/accessibility.md` checks on every changed screen. Record the result in `docs/accessibility.md`.
- Step 8: shortcuts do nothing outside the fact list, and the Unverified confirm step can't be skipped. Step 12: VoiceOver on the citation popover. Step 14: 400% zoom.

## How we prove it works

Run moderated sessions with 5 to 8 classmates or a TA in the nurse and clinician roles. Use the seeded synthetic patients, whose planted conflicts and labels are known (`data/labels.json`). Reset the stack with `docker compose down -v` between sessions. Run every task once on the current UI for a baseline, then again on the redesign.

| Metric | How we measure it in CareLoop | Target |
|---|---|---|
| Task success rate | An observer checklist. For review tasks, compare the final fact and conflict states with `data/labels.json`. | At least 90% for intake, 80% for review and conflicts |
| Time on task | `audit_log.created_at` from a patient's first to last decision, `documents.created_at` for uploads, and a stopwatch for reading time before the first action | 20% faster than baseline with no more errors |
| Wrong fact approved | `fact.approved` audit entries joined to planted wrong or Unverified facts | 0 planted safety errors approved |
| Missed conflict | `conflict.dismissed` entries and the open count on planted conflicts | 0 C2 conflicts dismissed. Every planted conflict decided with a note. |
| Decision reversals | Two or more `fact.*` audit entries on one fact | Report the count |
| System Usability Scale | The 10-item questionnaire after each session | At least 75 |
| Keyboard-only completion | The main workflow with Tab, Shift+Tab and Enter only, timed | 100%, within 1.5 times the mouse time |
| WCAG 2.1 AA | `tokens.test.ts`, the screen tests, and the in-page contrast script | No regressions, plus a VoiceOver pass and a 400% zoom pass |
| Trust calibration | New client events for source checks and dwell time before each decision, split by Unverified and verified facts | A clearly higher check rate on Unverified facts, and at least twice the dwell time before approving one |
| Recovery from Failed | `documents.updated_at` from Failed to a successful Retry | At least 90% recover without help |

**Limits.** Classmates are not clinicians, so they won't judge doses the way a real physician would. With 5 to 8 people, report counts, not percentages. Long-run trust drift, real interruptions, and real time saved against manual chart review can't be measured here. Report these limits plainly.
