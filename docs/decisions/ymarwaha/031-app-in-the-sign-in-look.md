# 031: Every signed-in screen in the sign-in look: gradient chrome, a rounded page, white cards, icon user controls

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the top bar's background, glow and bottom line in `030` (its brand stays) and, from `sbhargava24/023`, the flat bordered panels, the 4 and 6 px radii and the teal primary button. Its rail tiles are replaced by the collapsible rail in `032`, and its rounded page sheet by the straight, shadowed edge in `033`. The gradient top bar is replaced by a light one in `035`, with the brand in the rail.
- **Checkpoint:** None (a frontend design follow-up)

## Context
Sign-in and the signed-in screens looked like separate products. The latter also needed room for clinical tables and phone controls.

## Decision
Use one viewport-fixed navy-to-teal gradient across the bar and rail. Darken the teal end for white text (6.5:1) and light focus rings (3.3:1). Set a rounded page and matching sticky patient banner over it, with one faint wash. Use softer, smaller corners on white cards than on sign-in. Add a light hairline in dark mode where shadows disappear. Share the navy primary pill with sign-in, including teal hover and press states. Preserve clinical red for risk, subject to `029`.

Keep a native language selector and named icon buttons for theme, account and logout. Show delayed tips on hover and keyboard focus, immediately with reduced motion. Give the initials button the user's full name and role. Its disclosure exposes name, role and email on touch too. Use `aria-expanded` and `aria-controls`, dismiss outside and return focus on Escape. On phones show the mark alone and place navigation below the bar.

## Rejected
- Separate gradients created a seam. A transparent sticky bar or the full sign-in gradient compromised contrast. Glows, patterns and heavy shadows competed with dense tables.
- Clipping cards to round their tables breaks sticky headers (`sbhargava24/034`). Round the corner cells instead.
- Visible account details crowded phones. A command menu added arrow-key handling and duplicated logout. Native title tips missed keyboard focus and generated text could repeat accessible names.

## Consequences
Shared tokens and components apply changes across screens. Test both gradient ends, avatar naming and disclosure focus.
