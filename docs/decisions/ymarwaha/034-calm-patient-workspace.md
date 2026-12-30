# 034: The patient workspace reads at a glance: one header card, counts on the tabs only, pills, icons with tips

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces `026`'s work strip (its counts, tones and announcement stand) and the look of the workspace's header, allergy band, tabs, `DocumentPipeline` and upload panel; the rest of `026`, `023` and `sbhargava24/023` stands.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The header repeated work counts, understated unknown allergies and took up a third of a laptop screen. Documents reserved a column for occasional uploads. Facts repeated provenance while leaving little room to read the source.

## Decision

### Patient identity and safety
Keep the breadcrumb, name, identity and allergies together in a compact card. Wrap onto another line before hiding safety information. Follow NIST order for birth date and age, sex and MRN. Give identity icons visible tips and hidden text labels. Static values need no extra tab stops.

Preserve all four allergy states and the “may be incomplete” rule (`sbhargava24/028`). Known allergies get a red risk label and named allergens. Use amber for missing or unavailable records because uncertainty requires checking. Loading stays neutral. Always show the words and an icon.

### Work and status
Keep review, conflict and failed-document counts on the labelled tabs where staff act. Retain hidden count units and the Failed announcement (`023`). Show Summary status for Out of date, Failed or Writing. Keep zero and up-to-date states quiet. Scroll tabs horizontally on phones.

Give `StatusLabel` a dashed edge for AI and a red edge for patient risk (`ymarwaha/020`, `sbhargava24/023`). Use solid `CountPill` badges because a dashed count looked like a spinner. One shared `Tip` serves hover and keyboard focus, without delay under reduced motion. Hide duplicate tip text from screen readers and expose it when it supplies the accessible name. Keep Retry, Approve, Correct and Reject visible in words. Navigation and dismiss buttons can use named icons with shortcut hints.

## Merged with sbhargava24/036

### Documents
Keep one full-width card. **Upload document** opens an inline form and focuses the real file input covering a solid drop zone. Associate file limits with the input. Accept PDF, PNG and JPG. Dropping a file anywhere on the card opens the same form with that file. Ignore non-file drags. Validate once on Upload so staff can set type and date first. Hide the opener while editing. Cancel or success restores it and its focus. A refusal keeps the form open and focuses Upload.

Show type under the linked filename, retaining date, uploader and status on narrow screens through horizontal scrolling. Identify file kind and announce new-tab links. Sort by filename rather than type. Show only the current processing step visually, with all steps in an ordered list and `aria-current="step"`. Include the fact count on Done, or an amber failure reason and Retry.

The merge retains three changes from `sbhargava24/036`.

- **Upload a new copy** restarts the same form with the failed file identified, its type and date filled in and focus on file selection.
- A completed document with facts links to Facts, naming the file and fact count.
- Explain reading below the table. With no files, describe upload and drop once. Hide that message during upload.

### Facts and reading
Start on Waiting for review when work remains, otherwise All. Remember the filter for the session. Group Waiting, Verified and All as pressed buttons with counts and full accessible names. Keep a newly decided row and Undo visible until the filter changes. Offer Show all facts for empty results. J/K and position announcements track visible rows. Keep Previous and Next named, with their keys in tips only when enabled.

Make kind headings disclosures with `aria-expanded` and `aria-controls`. Show a separate waiting count only when it differs from the total. A named status icon preserves status, reviewer, date and source. Keep provenance and a full-width quote in the detail. Keep the explanation of which facts count keyboard-accessible and the shortcut toggle named.

Use equal columns from 1024 px, with a sticky source viewer below the banner and independent text scrolling. On smaller screens stack the viewer first, capped at half the viewport. Retain a hidden region heading. Use the document picker or filename as the visible title. Group page navigation, text size, quote, original and expansion controls, wrapping groups together.

Within the viewer only, Ctrl/Cmd with plus, minus or zero adjusts or resets text between 87.5% and 200%. Expand into a native modal reading view with the same controls, marked quote and larger text. Keep focus inside, respect reduced motion and return focus to Expand page on Escape or Collapse page.

Open **Search documents** inline, focusing the field and hiding the opener. Keep the “It decides nothing” note and isolate typing from A/C/R/J/K. Close or Escape discards results and restores focus. When there are no facts, offer search on its own.

## Rejected
- A sticky upload column, duplicate empty drop zone or separate drop handlers waste space and risk inconsistent validation. A modal obscures the list. Dashed borders already mean AI output. A separate Type column crowds status, and a second sort in the filename cell is hard to find.
- Removing decided rows immediately hides Undo. A permanent search field crowds filters, while a hidden mounted search complicates live announcements and focus.
- A narrower source column wraps the toolbar. Browser zoom enlarges the whole app. A wider permanent viewer squeezes the list, and duplicating review actions in the modal creates competing shortcut and focus rules.

## Consequences
Type sorting is lost. The Facts labels remained English in this pass. Recheck the header, tabs and merged Documents layout by hand against `docs/accessibility.md`, especially keyboard order, contrast and narrow screens. Tests cover counts, upload paths, focus restoration, filters, shortcut isolation and reading controls.
