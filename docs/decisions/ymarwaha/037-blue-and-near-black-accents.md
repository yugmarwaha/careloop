# 037: Interactive accents are blue and near-black, and the AI signal is violet; teal is only the brand's

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the single teal accent of `sbhargava24/023` and `031`'s teal primary-button hover, and the "AI is slate blue" proposal of `027`; the account panel's own `--account-*` palette from `035` ("Later passes on the shell") is folded into the shared tokens. The colour meanings of `020` (risk red, caution amber, human green, neutral grey) and the AI's dashed edge stand.
- **Checkpoint:** None (a frontend design follow-up)

## Context
Account settings had a private palette. Extending near-black and blue across the app risked making slate-blue AI output look interactive.

## Decision
Share two colour families across components, including the account panel.

- **Primary** gives filled actions, selected segments and avatars near-black weight, reversed in dark mode.
- **Accent** marks links, tabs, rail navigation, resizing, focus and selected rows. Combine tint, edge and checkmark for selection. Keep a 3 px ring with 2 px offset and at least 3:1 contrast, using a light ring on dark navigation.
- **AI** pairs violet with a dashed border on an unreviewed fact. The Summary and Patient overview say "AI-written" in the line under their title instead, because their sources are verified. Retain the other safety meanings in `020`. Keep teal for the brand, decorative surfaces and the existing sign-in field focus treatment.

## Rejected
- All-black controls blend into text. Filling the primary action blue would reduce its distinction from navigation.
- `#2563eb` measured 4.13:1 on its 16% tint and 4.52:1 on the header band. The tint misses AA. One darker blue, `#2159e0`, reaches 4.6:1 and 5.1:1 respectively without splitting the token.
- The slate blue proposed in `027` assumed teal links. Beside blue controls the dashed edge would have to carry too much of the distinction.
- Component overrides would recreate the account panel's competing palette. Only its decorative gradients remain local.

## Consequences
Shared tokens propagate without page edits. Check contrast on selected, subtle and tinted surfaces in both themes, including AI borders and focus rings. Earlier screenshots and the manual checks in `docs/accessibility.md` used teal.
