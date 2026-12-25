# 040: Redesign the UI as a clinical workstation

- **Date:** 2026-12-25
- **Status:** Accepted. Supersedes the look (not the behaviour) of `ymarwaha/029` to `037` and `sbhargava24/023`.
- **Checkpoint:** none (after the course)

## Context
The screens had grown by accretion: a teal-washed page, pill buttons, 20 px card corners, soft shadows everywhere, and paragraphs explaining each screen above the work. It read as a template, not a tool a clinician trusts, and the text slowed every task down.

## Decision
- **One system, in `frontend/src/styles/README.md`.** Cool greys carry the screen; deep navy frames it (the sidebar, in both themes); one clinical blue marks where to act, including the primary button; the safety colours keep their one meaning each. The token names stayed, so every screen moved to the new palette at once; the values, the scale (12 to 32 px, 13 for metadata) and the shapes (6 px controls, 10 px cards, no pill buttons) are new.
- **The chart banner.** The patient header is a full-bleed white band, sticky under the top bar: an initials avatar, the name, the identity as divided fields, the allergy strip across the full width (red with a chip per allergen, or amber when not recorded), then the tabs.
- **Fewer words.** Each screen keeps a title, the work and short labels. Explanations moved to tooltips, field hints or hidden text; screen-reader wording and every status word stayed.
- **Pictures in code.** The mark is an SVG tile with a heartbeat that closes into a loop (`BrandMark`, also `public/favicon.svg`); the sign-in screen's illustration (`pages/SignInArt.tsx`) and the empty states (`EmptyArt`) are SVG drawn from the tokens, so they are sharp, tiny, and follow dark mode.
- **Sign-in** is a split screen: the illustration and one line on navy, the form on white.

## Rejected
- **A component library (MUI, Chakra, shadcn).** A second styling system beside 50 tested components, and the generic look we were leaving.
- **Bitmap or stock illustrations.** Heavier, blurry at some sizes, and they cannot follow the theme.
- **Rewriting every component's markup.** The markup carries the accessibility work and 650 tests; the look is in CSS, so the CSS was rewritten and the markup changed only where a screen had too much text or the wrong structure.
- **Keeping the teal brand as the interactive colour.** Teal read as brand, not as "click here"; blue is the convention clinicians already know.

## Consequences
- New screens should compose `components.css` building blocks (`.card__header`, `.segmented`, `.search-box`, `.kv`, `.data-table`) rather than add their own.
- The contrast test still guards every colour pair in both themes.
