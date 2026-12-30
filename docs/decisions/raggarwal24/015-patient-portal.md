# 015: A patient portal where patients sign in and see their own record

- **Date:** 2026-12-05
- **Status:** Accepted. Supersedes `sbhargava24/031` (the patient sheet).
- **Checkpoint:** PP1 to PP15 (`docs/plans/patient-build-plan.md`; the design is `docs/plans/patient-portal.md`)

## Context

The Dec 8 deadline that favored a printed sheet no longer applied. Patients needed their records and original documents between visits. Two risks shaped the portal. A misfiled document could expose someone else's information, and a mistaken dose could look authoritative.

## Decision

**Separate access.** Require a unique `users.patient_id` for the patient role and forbid it for other roles. Admins identify the right patient by name, MRN and birth date, set a first password and record `user.created`. Users can change passwords. Deactivate accounts without deleting them.

Guard `/portal` with the patient role and derive patient identity exclusively from the session. Check document ownership and visibility on every request. Return 404 for inaccessible documents and 403 for staff routes reached by patients. Test every route's access class. Only `portal.py` decides which fields leave the staff system.

**Show evidence with its review state.** Show visible documents and non-rejected facts by default. Label Pending and Unverified facts **Not yet verified**, including reopened facts. Pending values passed automated checks. For Unverified facts, suppress amounts and quotes and link to the original page because the number itself may be wrong. Label Approved and Corrected facts **Verified by clinician**, with reviewer and date. Show only corrected values after correction.

Flag unresolved disagreement without asking patients to choose between conflicting doses. Keep review notes, conflict details, confidence, failures, clinician summaries, search, audit details and staff email private. Show patients their own MRN for clinic calls. Describe gaps in records without implying absence of disease or allergy (`sbhargava24/028`). Avoid inferred reference ranges or advice. Use code for plain-language details and preserve clinical names.

**Limit generation.** Keep the [patient sheet's overview checks](../sbhargava24/031-patient-sheet.md) and shared summary worker. Use `audience = 'patient'` and `patient-overview-v1`, one generating job per patient and audience. Supply only accepted facts from visible documents as untrusted data. Record who approved the overview and when. Only clinicians can approve ready, current work without open conflicts. Publish only the newest approved, current overview. Invalidate stale output after uploads, reviews or visibility changes through freshness checks including `facts_hash`. Evaluate readability, advice and approval blocking.

**Correct mistakes through staff.** Patients may flag one item or document. Store plain text in `concerns`, allow one nurse or clinician reply, limit both messages to 1–1,000 characters and allow 20 concerns per 24 hours. Record `concern.raised` and `concern.answered`. A concern never changes a fact or enters the model.

Staff can hide a misfiled document or discuss a result before release. Require a private reason. Remove the document, facts and associated concerns from the portal immediately. Audit hiding and restoration as `document.hidden_from_portal` and `document.shown_in_portal`.

## Rejected

- A printout lacked ongoing access to original evidence. Verified-only lists hid pending work. Stronger warnings could still expose an incorrect amount. Holding every upload for release added a second step to every document.
- Automatic or stale publication risked misleading patients even after sentence checks. A separate writer duplicated freshness and recovery logic.
- Shared staff routes with patient IDs invited probing and accidental disclosure. Self-registration required invitation and recovery infrastructure. Proxy accounts required consent and audit rules.
- Patient uploads expanded the model pipeline and staff queue. General messaging created a second inbox. The audit log tracks changes, so the team declined logging every view.

## Consequences

The [portal spec](../../specs/patient-portal.md) covers screens, labeled printing and data contracts. Design for 360 px phones, 16 px text, keyboard access and WCAG 2.1 AA contrast. Test both summary audiences and cover cross-patient exposure, hidden content, injection, abuse and stale overviews in the [threat model](../../threat-model.md). The demo seeds one account per synthetic patient using `SEED_PASSWORD` in `data/seed_app.py`.
