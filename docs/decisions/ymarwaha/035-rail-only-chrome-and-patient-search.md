# 035: The rail is the only chrome: brand and Sidebar toggle at its top, a light top bar, and a search over the assigned patients

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces `031`'s gradient top bar and `032`'s Sidebar toggle at the rail's foot; moves `030`'s brand into the rail; adds to `033`'s patient list. The rest of those records stands, and sign-in keeps its look.
- **Checkpoint:** None (a frontend design follow-up)

## Context
An L of dark chrome (a gradient top bar across the window and the rail down the left) framed every screen. The bar held only the brand and four small controls, but it drew a second dark band over the light page and cast a shadow along the top. The Sidebar toggle sat at the rail's foot, far from the brand it changes, and showed the word "Sidebar" when expanded. Staff with many assigned patients had to scan the rail's names by eye.

## Decision
- **The rail is the chrome.** It runs the full height of the window on the navy-to-teal gradient. At its top, the brand (mark and "CareLoop", a link to `/`; the mark alone when collapsed), then the links, the assigned patients and their search. It casts `033`'s edge and shadow onto the page as before; the top shadow is gone.
- **The Sidebar toggle sits beside the brand**, at the right end of the rail's top row when expanded, and under the mark when collapsed. It is a 40 px round icon button with no visible words: its hidden name is still "Sidebar", with `aria-expanded` and `aria-controls`, and a tip shows the name on hover and focus in both widths.
- **The top bar is part of the light page**: the page's own backdrop, a hairline under it, the language pill, Dark mode, the avatar and Log out at its right end, restyled for a light surface (white pills with the control edge and a soft shadow, ink icons, the page's focus ring, the accent edge for a pressed toggle; the avatar keeps its navy and teal ring). It is still the one banner and still sticky, so every sticky offset (`--topbar-height`) holds. Signed out it holds the brand alone; on sign-in it stays clear over the backdrop, as `030` set.
- **Tab order** is now the skip link, the rail (brand, toggle, links, patients), the top bar's controls, then `<main>`: the page reads left to right.
- **Under 768 px** the rail is a row at the top: the mark, then the links as tiles, scrolling away; the light bar follows it, sticky. No toggle, no tips, no patient list, as before.
- **A search over the assigned patients**, in the wide rail above the names: a 32 px rounded field on a faint white wash with a search icon, its label "Search patients" visually hidden and repeated as the placeholder ("Buscar pacientes"). It filters as the user types, by name or MRN, ignoring case and accents ("jose" finds "José"). A round light-teal clear button with a navy cross sits inside the field's right end while there is text ("Clear search", with a tip); Escape clears too, and the down arrow moves into the names. "No match" ("Sin resultados") shows in a status line that is on the page from the start, so it is announced. The field draws one ring on focus: its edge turns the light teal and doubles to 2 px. The filter runs in the browser over the list already loaded; nothing new is asked of the backend.

## Rejected
- **Keeping the gradient bar and moving only the brand.** The bar would be a dark band holding four buttons; the point is a calmer page.
- **A floating card for the controls in the page's corner.** It would cover content as the page scrolls; a sticky light bar keeps their place without a second surface.
- **The toggle at the rail's foot, as before.** It sits far from what it changes and under the patient list's scroll; the top is where people look for it.
- **The toggle replacing the mark on hover when collapsed.** Two controls in one place, one of which appears only on hover, is invisible to touch and keyboard users.
- **Words on the toggle when expanded.** "Sidebar" says nothing about the action; the panel icon with a tip is the common convention.
- **A search icon in the collapsed rail that widens it and focuses the field.** It adds a control and a focus jump for a list that is one click away; collapsed, the rail shows no names, so it shows no search.
- **Searching on the backend.** The list is the user's assigned patients, already loaded and short; a request per key would add load and delay for no gain.
- **An `aria-live` region around the names.** Each key would read the whole list; only "No match" is announced.
- **A native search field's own clear button.** Browsers draw it differently, and not at all in Firefox; one drawn button looks the same everywhere.

## Consequences
- `Layout.tsx` renders the rail before the header and draws the brand through one `Brand` function in both places; `.chrome-icon` and `.chrome-select` became `.bar-icon` and `.bar-select`, and `.app-header__brand`, `__mark` and `__word` became `.app-brand`. The bar's `::after` shadow and its `--rail-current` offset are gone.
- `messages.ts` gains `railSearch`, `railSearchClear` and `railNoMatch` in both languages.
- `Layout.test.tsx` looks for the brand in the rail, not the banner, and covers the search: filtering by name and MRN without accents, "No match", Escape, the clear button, the down arrow and the Spanish label.

## Later passes on the shell
### One account button in the top bar
The bar's four controls (language pill, Dark mode, avatar, Log out) became one: an account button with a person icon, the user's name and a chevron (`AccountMenu.tsx`). Its panel holds, in order: a profile band (a 44 px near-black initials avatar, the name, the role as a small light-grey pill, the email with a mail icon; "Signed in as" for screen readers only) on a near-white band, then **Language** (a row per language: a two-letter badge, the language's own name, a hint in the interface's language, the chosen row light grey with a near-black edge, a filled near-black badge and a check; no flags), **Appearance** (Light and Dark as a segmented control with sun and moon icons, the chosen part filled near-black), a divider and **Log out**. The button is a disclosure named by the full name and role; under 768 px it shrinks to the icon and chevron. Opening moves focus to the chosen language; each set is a radio group with one tab stop where the arrows move and choose; Escape, a click elsewhere, or tabbing out closes it, returning focus to the button when focus was inside. Open, the button takes a faint tint, not a second ring, so a mouse click never looks like keyboard focus. Log out still signs out even if the server is down, then goes to `/sign-in`. The panel and button use their own `--account-*` palette: neutral whites and greys with near-black (`#111827`) accents, inverted to near-white in dark mode, so the person's settings stand apart from the record's teal; every pairing passes AA. This replaces the bar's controls described above and `031`'s avatar panel.

### A light rail, as an experiment with a switch
Every rail colour is a `--rail-*` custom property in one of two sets in `index.css`, `[data-rail-theme='dark']` (the sign-in gradient, as before) and `[data-rail-theme='light']`: a soft cool teal tint, ink words, the current item white with a teal bar and icon, hover a teal wash, "Care" in ink and "Loop" in teal, a crisp 1 px edge and a soft shadow. `RAIL_THEME` in `Layout.tsx` picks the set; it is `'light'` while the team tries it, and going back is that one line.

### The Sidebar toggle, the rail's width, and first names
- **The toggle** is a soft 32 px round button with `ChevronsLeft`, turned half a circle to point right when collapsed (200 ms, none under reduced motion); its name, `aria-expanded`, `aria-controls` and tip stay.
- **The wide rail's width is set by dragging its right edge** (`RailResizer.tsx`): an 8 px handle, unseen until hover or focus, then a 2 px line in the rail's accent and a col-resize cursor. The drag sets `--rail-width-expanded` live (the column, the words and the shadow follow), clamped to 180–360 px; below 140 px it collapses to the 72 px icons, and dragging out from the icons widens it. Double-click restores 220 px. The handle is a focusable `separator` ("Resize sidebar", `aria-valuenow`/`min`/`max`, "Collapsed to icons" as the value when collapsed): Left and Right move 16 px (Left past the minimum collapses, Right from the icons widens), Home and End go to the bounds. The width is the `railWidth` preference (`careloop.railWidth`). Dragging uses pointer capture, stops the column's easing and text selection. Hidden under 768 px.
- **The assigned patients show first names** ("Jay"), or the first name and last initial ("Jay C.") where two share a first name. The full name shows in the shared `Tip` beside the row on hover and keyboard focus (fixed to the window, since the scrolling list would clip it) and stays the link's accessible name, with the waiting count in words. Search still matches the full name and MRN.

### Rejected
- **A native `<select>` for the language, or a separate globe button.** The select cannot show the hint or the badge, and a second button brings back the busy bar.
- **A menu (`role="menu"`) for the panel.** It holds a profile, two choice sets and a button, not a list of commands; radio groups and a button are what it is.
- **Teal accents in the panel.** Tried first; beside the teal rail and page they read muddy and made the settings look like part of the record.
- **Flags for languages.** A flag names a country, not a language.
- **Dark mode as a toggle in the panel.** "Light" and "Dark" side by side say the state and the choice at once.
- **Replacing the dark rail outright.** Kept as a switch until the team has seen both.
- **Swapping two icons on the toggle.** A turning chevron reads as one control pointing where the rail goes.
- **Free resizing to any width, or a width per screen.** Below about 180 px the words cut off and above 360 px the page loses its tables' room; one remembered width is enough.
- **Truncating full names with an ellipsis, as before.** Long names cut at the same place ("Derrick Zachar…") and look alike; first names are short and the tip has the rest.
- **The native `title` for the full name.** It shows late, never on keyboard focus, and differs by browser.

### Consequences (later passes)
- New: `AccountMenu.tsx`, `RailResizer.tsx`. `messages.ts` drops `darkMode` and gains `languageHints`, `appearance`, `themes`, `railResize` and `railResizeCollapsed`. The preferences gain `railWidth` and `RAIL_WIDTH`/`clampRailWidth` in `context.ts`. `.bar-icon` and `.bar-select` are gone from `index.css`.
- Tests: `Layout.test.tsx` opens the account panel for the language, appearance and Log out, and covers the resize handle and first names; `auth.test.tsx` logs out through the panel; `preferences.test.tsx` covers `railWidth`.

