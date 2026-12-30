# 030: A ring-and-heartbeat mark, a two-colour wordmark, and a top bar lit from the brand; no environment tag

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the top bar's brand and environment tag in `docs/mockups/redesign/proposal.md` (sections 3 and 10). The bar's background, glow and bottom line are replaced by `031`; the brand stays.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The arc resembled a loading spinner. “Local” and “Demo” conveyed little because every installation was a demo.

## Decision
Use a ring returning to a dot around a heartbeat. Share the decorative SVG through `BrandMark`, with unique gradient IDs and colours set by the surrounding surface. The home link keeps one accessible name, “CareLoop”. Set “Care” in white and “Loop” in teal. Keep brand colours independent of action colours (`sbhargava24/023`).

Join the bar to the rail with a dark navy-to-teal gradient, a static glow at the mark and a line fading from it. Use a plain border in forced colours. Only sign-in allows a clear bar. It scrolls away with the page over the darkest part of the backdrop, where white and teal contrast at 11.9:1 and 6:1.

## Rejected
- An arrow suggested refresh, a small heart lost definition and a pulse animation drew attention without a state change.
- Weight alone barely distinguished the two words. Gradient lettering blurred and lost contrast. Surface variables avoid hard-coding a variant for each background.
- A translucent sticky bar would let passing tables wash out controls. The full sign-in gradient also grew too light. An opaque bar or divider on sign-in created a seam.

## Consequences
Shared bar height keeps sticky offsets aligned. Check text, icons and focus contrast at both gradient ends, and verify that the brand link keeps its name without the environment tag.
