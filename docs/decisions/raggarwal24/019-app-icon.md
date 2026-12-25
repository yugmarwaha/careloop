# 019: The CareLoop mark as the browser icon, and a white heartbeat in dark mode

- **Date:** 2026-12-05
- **Status:** Accepted

## Context
Every page of the app (staff screens, admin and the patient portal) had the browser's blank icon on its tab. The app's mark is `BrandMark.tsx` (decision `ymarwaha/030`), an inline React SVG whose colours come from CSS custom properties. The page's `<head>` is plain `frontend/index.html`, which cannot render a React component or read the app's CSS.

Separately, where the mark sits on a surface rather than the chrome (the sign-in card, and the brand at the top of the light rail), its heartbeat took `--color-chrome`, the darkest navy, which stays navy in dark mode. On the dark card it vanished.

## Decision
- **`frontend/public/favicon.png` is the tab icon,** linked from `index.html` with `rel="icon"`, so every route shows it. It is the mark alone, the ring, its dot and the heartbeat, in the mark's own light colours (the ring from `#6cc6d4` to `#e3f6f8`, a white heartbeat), on a transparent 64 px square. It was rendered with headless Chrome from an SVG of `BrandMark.tsx`'s paths shown at 64 px:
  `"Google Chrome" --headless=new --default-background-color=00000000 --window-size=64,64 --screenshot=favicon.png icon.html`.
- **The heartbeat on a surface takes a new token, `--color-brand-beat`:** the chrome's navy `#142030` in light mode, white in dark mode, as `--color-brand-loop-ink` already flips. `tokens.test.ts` holds it to 3:1 on the surfaces in both themes. On the chrome itself the heartbeat stays `--color-on-chrome`.

## Rejected
- **The mark on a rounded navy tile, as an SVG with a PNG for iOS home screens.** It read on light and dark tabs alike, but the team chose the bare mark and a PNG. The cost: on a light tab bar the white heartbeat does not show and the pale ring is faint.
- **The light rail's colours (a teal ring, a navy heartbeat) for the icon.** They read on a light tab and vanish on a dark one; the team kept the light colours.
- **Overriding the heartbeat only in the sign-in card's dark-mode rule.** The light rail's brand has the same problem, and one token that flips with the theme serves both.

## Consequences
- A change to the mark in `BrandMark.tsx` means rendering `favicon.png` again with the command above; `BrandMark.tsx`'s comment says so.
- There is no home-screen icon for iPhone and iPad: iOS falls back to a screenshot of the page.
