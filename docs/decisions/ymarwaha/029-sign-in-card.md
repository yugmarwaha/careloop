# 029: Sign-in as a rounded card on a gradient, with icon fields

- **Date:** 2026-12-05
- **Status:** Accepted. Supersedes the look in `sbhargava24/025` where they disagree; its centring stays.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The generic form gave sign-in little identity. The chosen reference used a gradient, rounded card, underlined fields and a dark pill button. The design also needed to explain success and failure without revealing which accounts exist.

## Decision
Centre the white card in the window over a navy-to-teal background, allowing short screens to scroll. The clear bar in `030` leaves no visible boundary to centre below. Keep static radial glows away from the wordmark for contrast. Use a recoloured, decorative `BrandMark` above “Welcome back” and “Sign in to CareLoop”. Keep “Sign in” for the button and browser title.

Give each field a real, visually hidden label, a matching placeholder and a decorative icon. Keep 4.5:1 placeholder contrast and a 3:1 underline. A thicker teal underline and icon replace the boxed focus indicator only here. Keep the button inside the card, navy at rest, teal on hover and darker when pressed. Disabled states stay neutral.

- **Success.** Only a sign-in completed on this page draws green ticks and underlines, staggered so both register. Announce “Signed in” through `role="status"`. Keep the signed-out frame until redirect to the requested page or role home after 1,300 ms. Reduced motion shows the result immediately for 600 ms. Existing sessions redirect immediately.
- **Failure.** A 401 reports “That email and password don't match. Try again.” Other errors explain the failure when possible. Put one persistent `role="alert"` below the password, mark both fields invalid and connect both through `aria-describedby`. Keep the email, clear and focus the password, then remove the error on edit. Give the card one small shake and both fields red icons and underlines. Suppress motion when requested.

## Rejected
- Placeholder-only fields lose their labels on entry. Visible labels repeated the hints, so sighted users rely on icons once typing begins.
- Per-field refusals could disclose registered emails. Toasts expire and a separate amber banner feels remote from the fields. Dedicated sign-in red and green avoid reusing clinical tokens (`020`, `sbhargava24/023`). No patient appears here.
- The overlapping button looked clipped and complicated focus contrast. A second wordmark duplicated the bar. Moving glows distracted from feedback.
- Immediate navigation hid confirmation. Delaying authentication itself would block unrelated callers. The page owns the short pause.
- Remembering a session risks shared computers and lacks backend support. No reset flow exists. Removing the access notice changes no server checks.

## Consequences
Tests cover accessible names, focus, announcements, feedback contrast and redirects. Their timeout must accommodate the success pause.
