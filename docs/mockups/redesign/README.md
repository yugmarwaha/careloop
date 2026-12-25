# Redesign

The proposal and mock-ups for the "clinical command center" redesign of the CareLoop frontend. Nothing here is app code. Samarth builds the redesign from these files, in the order `brief.md` section 6 gives, after the contract changes in `proposal.md` section 6 are settled.

| File | What it is |
|---|---|
| `brief.md` | Yug's brief for the redesign: what the app must look like, the banned list, and how to build and verify it. |
| `proposal.md` | The answer to the brief: research summary, design tokens with contrast ratios, app shell, patient banner, every screen with its states, contract changes, rejected options, and open questions. Section 10 is Samarth's review before the build: the changes to the rest, and the answers to the open questions. |
| `contract-audit.md` | What the redesign must keep, screen by screen and component by component: routes, states, actions, accessible names, focus moves, and the strings each test asserts, read before the build; record `sbhargava24/023` lists what the build changed on purpose. |
| `mockup-patient-list.html` | The patient list at 1440 px, as static HTML with the real synthetic patients. Open it in a browser. |
| `mockup-facts.html` | The Facts tab for SYN-00003 (Dominique Kiehn): source page on the left, facts on the right, the penicillin and amoxicillin conflict. Open it in a browser. |
| `contrast.py` | Computes the WCAG contrast ratio of every token pair in the proposal. Run `python3 docs/mockups/redesign/contrast.py` from the root. |
| `contrast-results.md` | The output of `contrast.py`: 60 pairs, 0 failures. |
| `src/` | The generator for the two mock-ups: `shell.css` holds the tokens and shared styles, `patient_list.py` and `facts.py` the page fragments. `python3 docs/mockups/redesign/src/build.py` writes both HTML files. |

The mock-ups load IBM Plex Sans and Mono from Google Fonts for preview only. The app self-hosts the fonts through `@fontsource` (`proposal.md`, Typography).

The research behind the proposal is in `docs/decisions/ymarwaha/027-redesign-research.md`.
