# 031: Every signed-in screen in the sign-in look: gradient chrome, a rounded page, white cards, icon user controls

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the top bar's background, glow and bottom line in `030` (its brand stays) and, from `sbhargava24/023`, the flat bordered panels, the 4 and 6 px radii and the teal primary button. Its rail tiles are replaced by the collapsible rail in `032`, and its rounded page sheet by the straight, shadowed edge in `033`. The gradient top bar is replaced by a light one in `035`, with the brand in the rail.
- **Checkpoint:** None (a frontend design follow-up)

## Context
After the sign-in redesign (`029`, `030`) the app looked like two products. Sign-in was a navy-to-teal gradient with a clear top and a white 36 px card; every screen after it had a separate dark navy bar with a glowing hairline, a darker rail, a plain grey page, flat bordered panels, and the user's name, role and a boxed **Log out** in words. Yug asked for every signed-in screen to share the sign-in design language: the same top, a calm page, cards like the sign-in card, and the user controls as icons.

## Decision
- **One gradient for all chrome.** `.app-shell` defines `--chrome-gradient`: 135°, from `--color-sign-in-deep` (the backdrop's own top-left navy) to `--color-chrome-tide`, now #2a6673, the backdrop's mid teal darkened until white passes AA (6.5:1). It is laid against the window (`background-attachment: fixed`), and the top bar, the rail and the shell all use it, so bar and rail are one surface with no seam, and the brand sits on the same navy in the same place as on sign-in. No bottom line, no glow behind the mark; the mark keeps its halo, as on sign-in. Because the gradient is fixed to the window, no control on the chrome ever sits past the window's far corner, so checking every chrome colour against both ends covers the whole bar: white text and icons, the brand teal and the light-teal focus ring (3.3:1 at the teal end) are rows in `tokens.test.ts`.
- **The page is a sheet set into the chrome.** With the rail, `<main>`'s top-left corner is rounded 36 px (`--sheet-corners`; both top corners at 20 px under 640 px, where the rail is a row), and the gradient shows in the curve: the same "white thing on the backdrop" as the sign-in card. The patient banner, which sticks over the top of the page, takes the same corners and the same backdrop.
- **The page surface is calm.** `--color-page` becomes #f1f6f7, a cool near-white with a breath of teal, and `--page-backdrop` adds one wide, faint teal wash in the top right (14% of the brand teal), fixed to the window so the banner's copy lines up. Nothing else: no pattern, no second glow.
- **Cards echo the sign-in card.** `.card` is white, `--radius-lg` (20 px), no border, `--shadow-card` (a soft two-layer shadow with a near-invisible hairline ring), 24 px inside (16 under 640 px). The Conflicts and Timeline tables, drawn as one panel each, use the same three tokens; a table that fills a flush card rounds its corner cells instead of clipping the card, so its header can still stick. The dialog and the avatar panel take 20 px corners. In dark mode `--shadow-card` becomes a light hairline and a deep shadow, since a shadow alone vanishes on a dark page.
- **User controls are icons.** The language picker stays a native select, now a pill. **Dark mode**, the user and **Log out** are 36 px round `.chrome-icon` buttons, each named by visually hidden words and showing the same words in a small white `.chrome-tip` under it on hover and keyboard focus (after 400 ms, at once under reduced motion). The user is `AccountButton` in `Layout.tsx`: their initials (`initials()` in `format.ts`) on the darkest navy, ringed in the brand teal; its name is "Priya Nair, Clinician", from hidden text, so the full name is in the accessible tree on every screen. A click opens a small panel with "Signed in as", the name, role and email (`aria-expanded`, `aria-controls`); Escape closes it and returns focus, a click elsewhere closes it. Every control keeps the light-teal focus ring.
- **Buttons are pills, and primary is the sign-in button.** Every `Button` is `--radius-pill`. Primary takes new `--color-primary` tokens: navy at rest, the accent teal under the pointer, the darker teal pressed, with a slight shadow; in dark mode the light accent with dark text. The sign-in button now uses the shared primary and only sets its size, so its look comes from one place.
- **Mobile (375 px).** The brand shows its mark alone, as on sign-in; the picker and three icon buttons fit beside it; the rail is a row of rounded tiles on the same gradient under the bar.

## Rejected
- **The sign-in gradient's own stops on the chrome** (to its near-white end). Past the middle it is too light for white icons; the chrome keeps the gradient's first half, darkened at the teal end.
- **A separate gradient on the bar and on the rail.** Each would start again at navy, so the corner where they meet would show a seam; fixing it to the window makes one surface.
- **A clear, see-through bar on every screen,** as on sign-in. Content scrolls under the sticky bar; light tables would wash out its icons.
- **Keeping the glowing teal line under the bar.** On sign-in there is no line; the rounded page edge now marks where the chrome ends.
- **A large or patterned backdrop on the page,** such as the sign-in glows. Dense clinical tables need a quiet surface; one faint wash is enough.
- **The sign-in card's 36 px corners and float shadow on every card.** Too round and too heavy for dense tables and stacks of panels; 20 px and a softer shadow read as the same family.
- **Clipping a flush card with `overflow: hidden`** to round its table. A clipping box stops the sticky header from sticking (`sbhargava24/034`).
- **The name and role as visible text beside an avatar.** It is what Yug asked to remove, and on a phone it crowded the bar.
- **A menu (`role="menu"`) under the avatar with Log out inside.** Menus need arrow-key handling and a second Log out would duplicate the button; a plain disclosure with who is signed in is simpler and serves touch screens, where a tooltip never shows.
- **Native `title` tooltips.** They do not show on keyboard focus, wait over a second, and would repeat the name a screen reader already reads.
- **A tooltip as `::after` with `attr()`.** Some browsers add generated content to an element's accessible name, so it would be read twice.
- **Keeping the primary teal** with only the pill shape. The sign-in button would then be the one navy button in the app; one look for the primary action is the point.
- **Red anywhere new.** Red stays patient risk, with the sign-in card the one exception (`029`).

## Consequences
- `--color-chrome-raised` and `--color-chrome-text` are gone, with their rows in `tokens.test.ts`; `--color-chrome` stays for the primary button and the sign-in mark. `.chrome-button` is replaced by `.chrome-icon`.
- `Layout.test.tsx` finds the user by the avatar's name ("Priya Nair, Clinician"), still finds the name and role as text, and opens and closes the panel; `format.test.ts` covers `initials`.
- Every screen picks the look up from the shared `Card`, `Button`, `.data-table` and the tokens; no page changed except the patient banner's backdrop and corners, and the Conflicts and Timeline panels' tokens.
- The proposal's token table, radius, elevation and shell notes describe this look; older mock-ups stay as history.
