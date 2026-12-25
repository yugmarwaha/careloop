# 030: A ring-and-heartbeat mark, a two-colour wordmark, and a top bar lit from the brand; no environment tag

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the top bar's brand and environment tag in `docs/mockups/redesign/proposal.md` (sections 3 and 10). The bar's background, glow and bottom line are replaced by `031`; the brand stays.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The top bar's brand was a 24 px open teal arc closing on a white dot and "CareLoop" in 16 px semibold white, followed by an outlined tag reading "Local" under `npm run dev` and "Demo" in a build. Yug asked for a more distinctive brand that fits the navy and teal, and for the tag to go: every copy anyone sees is the demo, so the tag said nothing.

## Decision
- **The mark** (`BrandMark` in `frontend/src/components/BrandMark.tsx`, first written as `CareLoopMark` inside `Layout.tsx`) is a 28 px inline SVG: a ring open at the top, drawn from the top left down and round to the top right, its stroke fading from `--color-brand-loop` (#6cc6d4) to `--color-brand-loop-light` (#e3f6f8), closing on a light dot; inside it, one white heartbeat. The loop is care that comes back round; the beat is the patient. Thick round strokes on a 32-unit grid keep it crisp at 28 px. It is `aria-hidden`. It became a shared component when the sign-in card started showing it too: its colours are the `--brand-mark-*` custom properties, which fall back to the chrome's colours and which a light surface sets (the card: teal ring, navy beat); its gradient id comes from `useId`, so the top bar's copy and the card's never share one.
- **The wordmark** is "Care" in white and "Loop" in `--color-brand-loop`, both 20 px semibold with -0.015em tracking, as two adjacent spans so the link's accessible name stays "CareLoop". The teal passes AA as text on the chrome (8:1), and `tokens.test.ts` checks it.
- The brand colours are their own tokens. They are not the accent, which stays for primary actions, links, focus and selection (`sbhargava24/023`), and they mean nothing.
- **No environment tag.** `ENVIRONMENT`, its markup and `.app-header__env` are gone.
- **The bar is lit from the brand** (added the same day, after Yug found the flat navy strip plain). The bar is 56 px (`--topbar-height`, was 48) and the mark 32 px (was 28), with 10 px between mark and word. Its background is `--color-chrome` at the left, so it joins the rail as one L of chrome, deepening at 100 degrees to `--color-chrome-tide` (#17394a) at the user's end: the same navy-to-teal direction as the sign-in backdrop below it, kept dark. A soft radial teal glow sits behind the mark, which also casts a faint halo of its own teal. The hard bottom border is replaced by a 1 px brand-teal line, brightest under the mark and fading across the bar, with a faint glow. One idea: the light comes from the brand. Nothing moves. `chrome-text`, `on-chrome` and the focus ring pass AA on both ends of the bar, and `tokens.test.ts` checks the new end. The Log out hover is a 10% white wash, since the navy raised colour looks like a hole on the teal end. In forced-colours mode the line becomes a plain border.

- **The bar is clear on sign-in.** On `/sign-in` the shell takes `.app-shell--sign-in`: the bar drops out of the grid (absolute over the top of `<main>`), loses its background, glow and bottom line, and the sign-in backdrop runs under it to the top of the window, so there is no dark strip and no seam. The brand keeps its colours: the backdrop's top-left corner is its deepest navy (#1b3a4f), where white is 11.9:1 and the brand teal 6.0:1. This is safe there and only there: nothing scrolls under the bar on sign-in, and the bar scrolls away with the page on a short screen. Every other screen keeps the opaque bar above.

## Rejected
- **Keeping the old arc and dot, only larger.** It read as a generic loading spinner.
- **A looping arrow round a dot.** An arrow says "refresh" or "sync" in most apps.
- **A heart shape in the loop.** Common to the point of clip art in health apps, and muddy at 28 px.
- **Two weights for "Care" and "Loop".** Tried in thought against two colours: at 20 px on navy the weight difference is weak, the colour difference is not, and both together was one idea too many.
- **A frosted, see-through bar (backdrop blur).** The page scrolls under the sticky bar; light tables and the white patient banner would show through and wash out the bar's text, so its contrast would depend on what is underneath. Sign-in is the exception above, because there the only thing under the bar is the backdrop.
- **Keeping the opaque bar on sign-in.** It left a dark strip with a hard seam where the backdrop began, two navies that almost but not quite matched.
- **A faint glowing line under the clear bar on sign-in.** With no edge to mark, a line floating over the gradient only looked like a seam again.
- **A `variant` prop on the mark (`on-dark`, `on-light`).** Custom properties let any surface set the colours it needs without the component knowing every surface.
- **The sign-in gradient itself across the bar.** Its mid and light teal fail contrast for the user's name and Log out, and the bar would stop reading as the same chrome as the rail.
- **A moving glow or a heartbeat that pulses.** Motion here would draw the eye on every screen for nothing; motion in this app shows a state change only.
- **A full-width teal line of even brightness.** It reads as a generic divider; fading it from the mark ties it to the brand.
- **A gradient on the wordmark text.** The light end would fail contrast and gradient text blurs at this size.
- **Keeping the tag, only in development.** Developers know which server they started; nobody asked for it, and it was the one thing in the bar that was not the brand or the user.

## Consequences
- Every sticky element below the bar uses `--topbar-height`, so the taller bar needed no other change; nor did the sign-in backdrop's height.
- `Layout.test.tsx` checks the signed-out bar shows no environment text; the link is still found by the name "CareLoop".
- The proposal's top-bar sketch and notes describe this brand. Older mock-ups stay as history.
