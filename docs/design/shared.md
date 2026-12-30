# Shared interface

| Review area | Status |
| --- | --- |
| Sign-in | Keep current |
| [Navigation and account menu across roles](#rail) | Approved |
| [Account settings](#inline) | Approved |
| [Appearance and language controls](#preview) | Approved |

## Rail

**Choice.** Use a collapsible left sidebar across all three workspaces. Rail keeps destination names visible and collapses to icons for a quieter screen. Tabs used a horizontal header with a top-right menu. Compact showed icons by default and opened a full-height account drawer. Neither alternative was selected.

**Desktop.** Start expanded at 248 px on a neutral surface with a subtle right border. Use 14 px IBM Plex Sans and the shared rail text color for navigation, the toggle and the account role. Use a semibold workspace heading in sentence case. Put the 44 px sidebar toggle above the account button. Hide the heading and toggle text on collapse. Stack left-aligned icons and labels in 44 px rows. Highlight the active destination with a pale teal rounded background and stronger teal text. Collapse to a 78 px strip with the mark, navigation icons, toggle and avatar. Keep the mark, toggle, navigation icons and avatar in place while the edge moves. The page keeps one width in both states. On toggle it slides as one piece with the sidebar, over 280 ms, to the center of the free space, without rewrapping or changing layout. Only dragging the edge resizes it. Skip animation during dragging and for reduced motion. Reveal labels on hover and keyboard focus.

| Workspace | Destinations shown in the review |
| --- | --- |
| Patient | Home, My health, Documents, History, Messages |
| Administrator | Users, Patient access, Audit log |
| Clinician and nurse | Worklist, Patients, Saved |

See the [administrator review](admin.md) for the three administrator destinations.

**Account menu.** Anchor the initials, name, role and chevrons at the bottom of the sidebar. Open a rounded popover above the trigger. Show the full identity and email, a close button, My account, language and appearance controls, then Log out. A long name may truncate in the trigger and must wrap in the popover.

**Small screens.** At widths up to 820 px or heights up to 500 px, use a top bar with the brand at left and avatar at right. Put the labeled destinations in a horizontally scrollable row underneath. Open the account menu from the top right and let its contents scroll on short screens.

**Acceptance checks**

- Switching destinations updates the active marker. Collapsing and expanding preserves the current page, and everything in it slides by the same amount without resizing.
- All destinations have accessible names and visible keyboard focus. Opening the menu moves focus inside. Escape, Close and clicking outside dismiss it and return focus to the trigger.
- Check each role in both themes and languages. Verify that long identities remain readable and every menu action stays reachable on a phone.

**Synthetic data notice.** Show it where someone could enter real information: sign-in, Add patient and Upload document. Keep it out of the sidebar, which is for navigation.

## Inline

**Account settings.** Open My account inside Rail for every role. Place a smaller identity card with initials, full name, role and email beside the change-password form. Stack identity above the form on narrow screens. Keep all fields visible together. The alternatives put the form in a dialog or split it into steps.

**Acceptance checks.** Label current password, new password and confirmation. Give each a visibility toggle. Show the 12-character minimum near the new password and explain the effect on other sessions before submission. Focus the first invalid field, keep the error beside it and allow retry. Disable repeat submissions while saving. On success clear the fields and announce confirmation. Exclude prototype sample controls.

## Dropdowns

Every `select` gets its look from one rule in [`index.css`](../../frontend/src/index.css). The list opens below the control, or above it when there is no room, and never over it. The current choice has a checkmark. The control is as wide as its longest option, so a choice never resizes it.

## Buttons

Buttons and inputs are 36 px high, 44 px for touch. A container can set `--control-height` for its whole group. A screen cannot resize one button.

## Dates

A date can be typed or picked. The calendar has month and year lists, six weeks for every month, a dot for today, and Clear and Today. Escape closes the calendar and leaves its dialog open.

## Preview

**Appearance and language.** Inside the Rail account menu, place a labeled English/Español selector above two side-by-side miniature workspace previews for Light and Dark. Use a border, label and checkmark for the selected theme. The alternatives used text segments or nested lists.

**Acceptance checks.** Changing either setting updates the visible workspace immediately without closing the menu. Keep the existing browser preferences and leave clinical text unchanged. Support radio arrow keys and keyboard selection of language. Both previews and the logout action must remain reachable on small screens.
