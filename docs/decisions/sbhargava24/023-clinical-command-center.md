# 023: The frontend looks like clinical software: Plex, a cool neutral base with one teal accent, and a dense command-center layout

- **Date:** 2026-12-02
- **Status:** Accepted
- **Checkpoint:** Frontend redesign (`docs/mockups/redesign/`)

## Context

Yug's first redesign (`ymarwaha/020`, `024`) gave colors consistent meanings. The next brief called for dense clinical work queues with clear evidence and patient identity. The proposal's section 10 and [research notes](../ymarwaha/027-redesign-research.md) informed these choices.

## Decision

- Self-host Latin IBM Plex Sans and Mono through `@fontsource`. Use tabular figures and reserve Mono with slashed zeroes for identifiers. Use Sans for transcriptions and link to the original for its typography.
- Put one teal action accent against cool neutrals and navy navigation. Pair each safety color with words and an icon. Red signals potential harm, amber uncertainty, green verification by a named clinician, dashed slate blue AI suggestions and grey inactive or system states. Highlight only the selected quote in yellow. Test contrast.
- Keep the [14 px accessibility floor](../../accessibility.md), a 3 px focus ring inset on table cells, and opt-in motion for state changes. Keep patient identity in NIST order, allergies and work counts visible.
- Put source evidence left of facts. Follow the visible grouping for keyboard navigation and the next waiting fact. Close unfinished forms on selection changes. Expand open conflicts by default.
- Use native tables for tabular data. Keep article, section and list semantics for Facts, Conflicts and Timeline with grid alignment. Offset sticky headers by the measured bars above them. Confirm deactivation and access removal with the affected identity visible.

## Rejected

- Inter needed character variants for I and l. JetBrains Mono was wider. Public Sans and Source Sans 3 suggested government services. System fonts varied in width, a CDN required connectivity and serif on cream obscured the distinction between workspace and original page.
- Blue actions competed with slate AI labels. Violet recalled the AI branding the brief rejected. Small 12 px labels broke the accessibility floor. “Verified” conveyed source checking more clearly than “Approved”.
- Universal tables changed tested semantics. Persistent scroll containers broke sticky positioning. Narrow document and audit columns split filenames or hid context, so upload stacked when needed and audit used the full width.
- API-order navigation jumped between groups. Collapsed open conflicts hid potential harm. Browser confirmation dialogs lacked consistent, testable context.

## Consequences

This superseded the AI and system hues in `ymarwaha/020` and the card layout and source position in `ymarwaha/024`. Temporary token aliases kept each migration commit working. The build added Plex fonts and Lucide icons.
