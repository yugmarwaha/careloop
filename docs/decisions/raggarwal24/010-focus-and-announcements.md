# 010: Focus moves to the next useful control, and every result is announced in a status region that is always on the page

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** RT4CP9

## Context
The keyboard-only pass on the deployed app (RT4CP9, with the RT6CP1 walkthrough) found one failure on six screens: an action that removes or disables the control that was pressed dropped keyboard focus to `<body>`, so the next Tab started from the top of the page. Approve, Correct and Reject on the Facts tab; Upload on Documents; Generate on Summary; Grant access, Remove and Deactivate on Admin. Several of those actions also finished in silence for a screen-reader user: an upload, a document finishing reading, a summary becoming ready, a search's results, an access change. Contrast, labels, headings, the skip link and text size all passed.

## Decision
- **After an action, focus goes where the work continues**, chosen per screen: the next fact waiting for review (or the same row when none waits); the button that opened a form, after Cancel; the submit button, after the server refuses; Upload, after an upload; the "Writing" notice while a summary is written, then the new summary's heading, or **Generate again** when it fails; the **Add staff** picker after an access change; **Add user** after a deactivation.
- **Each result is announced in a `role="status"` element that is rendered from the start**, with its text changed when something happens. A status region added to the page with its text already in it is often not read, so no screen adds one only when it has news. Failures stay in `Notice tone="error"`, which is an alert and is read at once.
- **The browser title names the open tab** of a patient ("Facts – Daniel Reyes – CareLoop"), through `PageHeading`'s `documentTitle`, so a screen reader says where the user is after switching tabs.
- **Each fix has a test** that checks where focus lands (`toHaveFocus`, inside `waitFor` because focus moves in an effect after the render) and what the status region says.

## Rejected
- **Keeping the pressed button on screen, disabled.** A disabled button cannot hold focus, so focus is lost all the same, and a button for a decision already made invites a 409.
- **Moving focus to a status message.** A message is not something to act on; the next control is. The status region reports, and focus stays on work.
- **An app-wide announcer component.** One more context for every screen to reach; a status element per screen is a few lines and keeps each screen's words with the screen.
- **A browser-based audit tool in CI (axe with Playwright).** It catches labels and contrast, which already pass and which `tokens.test.ts` and the page tests guard, but not where focus goes after an action, which was every failure here (decision `009` explains why the app has no browser test job).

## Consequences
A new screen action that removes its own control needs the same two things, a focus target and an announcement, and a test for each; `frontend/src/pages/README.md` says so. Native `<select>` menus could not be driven by the audit's simulated keys, so they were checked by role and label only; they are the browser's own control and keyboard-operable. The patient list and the conflicts tab were not built at the time of the audit and need the same pass when they merge.
