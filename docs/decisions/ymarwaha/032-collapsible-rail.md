# 032: A collapsible rail, icons by default; whole patient rows open the patient; a quieter language pill

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the rail's tiles in `031` (icon over a 14 px label, a white wash and light-teal edge for the current one); the rest of `031` stands. The wide rail's list of assigned patients is added in `033`. The Sidebar toggle moves to the rail's top, icon only, in `035`.
- **Checkpoint:** None (a frontend design follow-up)

## Context
In the `031` shell each rail item was a tile with an icon over its word. "Patients" ran past the 72 px tile, the words added little next to a familiar icon, and there was no way to see the words when they were wanted. On the patient list a click anywhere on a row already opened the patient (the name's link covers the row), but nothing showed it: no pointer, no change on the name. The language picker drew the browser's own outline and arrow, so after a click it showed a heavy ring the round buttons beside it never show.

## Decision
- **Two widths, one preference.** The rail is 72 px of icons by default, or 220 px (`--rail-width-expanded`) with each link's words after its icon. A toggle at the bottom of the rail (lucide `PanelLeftOpen` / `PanelLeftClose`) switches between them. The choice is `rail` in the preferences (`careloop.rail` in `localStorage`, `collapsed` or `expanded`), beside the theme and language, so it survives a reload and needs no new store. The shell's column eases between the two widths (`grid-template-columns`, `--motion-medium`); with reduced motion it snaps.
- **Words are always in the link.** Each link holds its words in `.app-rail__label`, hidden as `.visually-hidden` hides text while collapsed, so the link's name never changes with the width. Collapsed, a `.chrome-tip` to the item's right shows the same words on hover and keyboard focus, the tip style of the top bar's icon buttons. Because every width now has room for the whole name, "Users and access" is one message (`navUsers`); the visually hidden `navUsersMore` is gone.
- **The toggle is a disclosure.** It is a `<button>` outside the `<nav>` it widens, with `aria-controls` on the nav and `aria-expanded` for the state, so the links come first in tab order. Its name is the same in both states, "Sidebar" ("Barra lateral"), shown in its tip; the icon and `aria-expanded` carry the direction.
- **Items are 44 px targets.** Every rail item, the toggle included, is a 44 px row (`--rail-item-height`) with the icon in the same place at both widths, so nothing jumps while the rail opens. Hover is a faint white wash. The current link (`aria-current="page"`) has a stronger wash, semibold words and a 3 px brand-teal bar in the rail's left padding, on the bare chrome, where it passes 3:1 at both ends of the gradient (a row in `tokens.test.ts`).
- **Under 768 px** the rail is a row of tiles under the bar showing icon and words whatever the stored width; there is no toggle and no tip, and the current tile's bar sits under it. (This was 640 px; the rail now follows the 768 px point where `.grid-12` stacks.)
- **Rows show they open.** `.data-table--interactive` rows take the pointer and underline the name on hover. The name stays the row's one real link and tab stop (middle-click and screen readers use it), and its `::after` still covers the row; the Failed count stays its own link above that cover, and the sort buttons are in the header, outside the rows.
- **The language pill is drawn by us.** The select has `appearance: none`, no outline and medium 14 px text, with a lucide chevron inside the pill's right edge that lets clicks through. The pill, the same 36 px height and edge as the round buttons, takes the light-teal ring only while the select matches `:focus-visible` (`:has()`), so a mouse click leaves no ring.

## Rejected
- **Icons with no words anywhere.** A new or occasional user cannot tell what an icon means; the tip and the wide rail give the words without crowding the 72 px rail.
- **Expanded by default.** It takes 148 px from dense tables on every screen for links most users learn in a day; one click shows the words, and the choice is kept.
- **A changing name ("Expand sidebar" / "Collapse sidebar") with `aria-expanded`.** A screen reader would hear "Collapse sidebar, expanded", two states that can disagree. One name with the state is the ARIA disclosure pattern.
- **A toggle with `aria-pressed`.** It would read well ("Sidebar, pressed"), but the button shows and hides content, which is what `aria-expanded` and `aria-controls` say.
- **The toggle at the top of the rail, or in the top bar.** At the top it comes before the links in tab order; in the bar it crowds the user controls and sits far from what it changes.
- **A new store or hook for the rail width.** The preferences already store, validate and fall back for each display choice; a second mechanism would be a copy.
- **Hover-to-expand.** It shifts the page under the pointer and gives touch and keyboard users nothing.
- **A row `onClick` that navigates.** It duplicates the link, needs its own keyboard handling, and loses middle-click and "open in new tab"; the stretched link already makes the whole row the target.
- **Removing the select's ring with `outline: none` alone.** Keyboard users would lose the focus indicator; moving it to the pill keeps it for them only.
- **A custom listbox for the language.** A native select already works with keyboards, screen readers and phones.

## Consequences
- `Layout.tsx` wraps the rail in `.app-rail` (nav `.app-rail__nav`, items `.app-rail__item`, the toggle `.app-rail__toggle`); `.app-rail__link` is gone. `ChromeTip` takes `side` for the rail.
- `Preferences` gains `rail` and `setRail`; `preferences.test.tsx` covers the default, remembering and a stored value it does not offer. `Layout.test.tsx` checks the toggle's `aria-expanded`, `aria-controls`, the shell's `app-shell--rail-expanded` class, the stored choice, and the Spanish name. `PatientListPage.test.tsx` checks the row's links.
- A new top-level screen still adds one entry to `RAIL_LINKS`, now with its full name as one message.
