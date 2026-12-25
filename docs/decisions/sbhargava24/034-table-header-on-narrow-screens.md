# 034: On a narrow screen, a table's header sits at the top of its card

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** None (a layout bug found while checking the patient list at phone width)

## Context
Below 64rem (1024 px), `.card--flush` scrolls sideways (`overflow-x: auto`) so a wide table stays reachable. Setting one overflow axis to `auto` makes the card a scroll box in both directions, and a sticky element sticks to its nearest scroll box. So the `.data-table` header stuck to the card, not the page, and its `top: var(--sticky-top, var(--topbar-height))` (56 px, meant for "under the top bar") pushed it 56 px down inside the card, over the first row. On the patient list at 375 px the first patient's name showed above the column headers, and the header hid part of that row. The bug was on every width below 1024 px, phones and tablets alike, from the day the table helpers landed.

## Decision
- **Inside a flush card on a narrow screen, the header's `top` is 0.** One rule in the same media query in `components/components.css`: `.card--flush .data-table thead th { top: 0 }`. The header sits right above the first row. Because the card never scrolls down, the header no longer stays in view while the page scrolls on a narrow screen; it scrolls away with the table.
- **Desktop does not change.** From 1024 px up the card is not a scroll box, and the header still sticks under the top bar (or under the patient banner, through `--sticky-top`).

## Rejected
- **`overflow-x: clip` on the card.** It does not make a scroll box, so the header would stick to the page again, but the columns past the edge would be cut off with no way to reach them.
- **Giving the card a fixed height so it scrolls down too.** The header would then stick inside the card, but a phone would have a scroll area inside the page's scroll, which is easy to get stuck in by touch.
- **A different layout for phones (each patient as a card).** It may suit phones better, but it is a redesign of mock-up 1, not a fix.
- **A unit test.** jsdom does no layout and ignores media queries, so a test could only read the CSS text back. The check is by hand: at 375 px and 768 px the header's bottom edge meets the first row's top, and at 1280 px, after scrolling, the header stays 56 px from the top.

## Consequences
A table that needs its header to stay in view on a phone has to live outside a flush card, as the Conflicts and Timeline tabs do (their panels have no overflow). The admin tables sit in padded cards with no overflow, so they still stick under the top bar at every width.
