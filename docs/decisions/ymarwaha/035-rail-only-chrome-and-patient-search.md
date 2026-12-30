# 035: The rail is the only chrome: brand and Sidebar toggle at its top, a light top bar, and a search over the assigned patients

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces `031`'s gradient top bar and `032`'s Sidebar toggle at the rail's foot; moves `030`'s brand into the rail; adds to `033`'s patient list. The rest of those records stands, and sign-in keeps its look.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The dark top bar occupied a second band for a few controls. The rail toggle sat below a long list that staff scanned manually.

## Decision
Move the home link and Sidebar toggle to the top of the full-height rail, within reach above the scrolling list. Keep the mark alone when collapsed, with the toggle beneath it. Preserve the toggle's hidden name, `aria-expanded`, `aria-controls` and hover and focus tip. Keep the rail shadow from `033`. Use a light sticky banner above the page. Tab order runs from the skip link through rail, banner controls and main content. Sign-in retains `030`'s clear bar.

Below 768 px, the mark and labelled navigation row scroll away above the sticky bar. Omit rail resizing, toggle, tips, patient list and search.

In the expanded staff rail, filter previously loaded assignments by full name or MRN, ignoring case and accents. Give “Search patients” a real translated label and visible focus. Offer a named clear button and Escape to clear. Down Arrow enters the results. Announce only “No match” through a persistent status region.

## Later passes on the shell

### Account controls
Replace the four bar controls and `031`'s profile panel with one disclosure named by full name and role. On phones show only the icon and chevron. The panel presents initials, name, role, email, Language, Appearance and Log out. Identify each language in its own words with a translated hint. Show Light and Dark side by side. Use neutral high-contrast settings colours distinct from the record.

Focus the selected language on opening. Each radio group has one tab stop and arrows select. Escape, outside click or tabbing out closes the disclosure. Return focus to its trigger if focus was inside. Log out clears local sign-in and redirects even when the server is unreachable.

### Rail width and names
Keep both rail palettes behind `RAIL_THEME` while trying the light version. Rotate one chevron for the toggle unless reduced motion is requested.

Allow pointer and keyboard resizing. Remember one expanded width through `railWidth` between 180 and 360 px. Dragging under 140 px collapses to 72 px icons. Dragging outward expands. Double-click resets to 220 px. Use pointer capture and suppress easing and text selection during drags. The visible-on-focus handle is a named, focusable separator with value and bounds, announcing “Collapsed to icons” when collapsed. Left and Right move 16 px, collapsing below minimum or expanding from icons. Home and End reach the bounds.

Use first names and add a surname initial for repeated first names. Keep full names and waiting counts in accessible links. Show the full name on hover and focus in a fixed tip so list scrolling cannot clip it.

## Rejected
- Floating controls obscure content. A hover-only toggle replacing the mark excludes touch and keyboard users. Search in a collapsed rail jumps focus to a hidden list.
- Server search adds per-key latency. Announcing every result repeats the list. Native clear buttons vary by browser.
- A command menu misrepresents choice groups. A select hides language hints, flags conflate language and country, and a theme toggle conceals the other choice.
- Unbounded widths truncate names or crowd tables. Ellipses can make names indistinguishable, and native title tips miss keyboard focus.

## Consequences
Test disclosure and logout focus, bilingual search, accent folding, keyboard resizing and saved widths. First-name shortcuts still require full identity to distinguish similar patients.
