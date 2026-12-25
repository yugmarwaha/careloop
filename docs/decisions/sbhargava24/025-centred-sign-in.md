# 025: Centre the sign-in panel across the page

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** None (a follow-up to the frontend redesign, decision `023`)

## Context
The redesign proposal (`docs/mockups/redesign/proposal.md`, section 5) put the sign-in panel in the left third of the page, not centred, and the build followed it. The brief lists centred hero sections among the looks to avoid, because they read as a generic landing page. On the deployed app at a wide window (about 2000 px), the 400 px panel sat in the top-left corner with the rest of the page empty, which looked like a layout that failed to load rather than a choice. Yug's original mock-up 1 (`docs/mockups/01-sign-in.png`) has the panel centred.

## Decision
- `.sign-in` in `frontend/src/index.css` keeps its 400 px width and top margin and takes `auto` side margins, so the panel is centred across the page at every width. Under 640 px it keeps its smaller top margin and is centred the same way; on a phone it fills the width.
- The panel stays near the top and is not centred vertically, as in mock-up 1. It stays a plain form panel, with no hero, illustration or tagline, so the brief's reason against centred layouts does not apply.
- The proposal's sign-in paragraph and `frontend/src/pages/README.md` now describe the centred panel.

## Rejected
- **Keeping it on the left and filling the right with a product description.** That adds a landing-page hero, which the brief rules out.
- **Centring it vertically as well.** With a tall window the panel would sit far below the top bar. Mock-up 1 keeps it near the top.
- **Narrowing `<main>` with a max-width for signed-out pages.** That changes the shell for one screen when only the panel needs to move.

## Consequences
The sign-in screen now matches mock-up 1. No test checks the panel's position, so this changes no test.
