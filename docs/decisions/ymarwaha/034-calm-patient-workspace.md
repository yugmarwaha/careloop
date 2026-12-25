# 034: The patient workspace reads at a glance: one header card, counts on the tabs only, pills, icons with tips

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces `026`'s work strip (its counts, tones and announcement stand) and the look of the workspace's header, allergy band, tabs, `DocumentPipeline` and upload panel; the rest of `026`, `023` and `sbhargava24/023` stands.
- **Checkpoint:** None (a frontend design follow-up)

## Context
At first look a patient's page was confusing and hard to read. The header had three competing zones: the name with small grey "Born", "Sex" and "MRN" labels, and a top-right work strip whose badges repeated the counts already on the tabs. "Allergies not recorded" was a thin grey strip that read like a generic notice, though allergies are safety-critical. The tabs were 14 px, and their AI count was a dashed chip with a circle-dashed glyph ("◌ 14") that looked like a spinner. The Documents table showed status as three joined dots, file names as underlined links with external-link icons, and the upload panel a raw "Choose File / No file chosen" button in a tall card. Text was small and grey, with many borders. The other tabs (Facts, Possible conflicts, Timeline, Summary) had the same 14 px rows and edged chips.

## Decision
- **The header is one white card** (`PatientHeader`; tightened under "Documents tab layout" below): a small breadcrumb, the name, and beside it the identity as soft grey chips in NIST order: born (date in mono, age in semibold), sex (semibold), MRN (mono). Each chip's label is an icon (cake, person, ID card) whose word shows in a tip on hover. The word is also the chip's hidden text, so the text still reads "Born 2 Mar 1968 (58 y) Sex Male MRN SYN-00412" and tests and screen readers keep it.
- **No work strip.** Facts to review, open conflicts and Failed documents are counted on the tabs only. The Summary tab shows its status when it asks for a look or is being written (Out of date, Failed, Writing…); Up to date and None yet stay quiet, as a zero count does. `023`'s `role="status"` sentence for Failed documents stays in the header, unchanged.
- **The allergy line sits at the card's foot**, under a hairline, and leads with a pill in words with its own icon. Known allergies: a risk-tinted band, a solid red "Allergies" pill and a white chip per allergen (red is patient risk). Not recorded and unavailable: an amber caution pill (check before prescribing), with the short explanation in ink, not muted grey. Loading: a grey pill. The four states, their words and the "may be incomplete" rule (`sbhargava24/028`) do not change. A label's full stop is read but hidden, since the pill ends it.
- **Tabs are 48 px with 16 px words and an icon each** (file, checklist, compare arrows, calendar, notebook); the labels stay visible, since five icons alone would not say which tab is which. The open tab is semibold ink, with an accent underline and its icon in the accent. On a phone the tabs scroll sideways in one row.
- **Counts are `CountPill`s**: a solid rounded pill of the tone's tint with its unit in hidden text ("Facts 4 to review"). No edge and no icon, because the tab's word says what it counts.
- **`StatusLabel` is a 28 px rounded pill** with a solid fill. Only two tones keep an edge: AI output its dashed one (`sbhargava24/023`'s marker) and patient risk its red one, now semibold. Every screen's statuses change with it.
- **`DocumentPipeline` shows one chip**: the current step's icon and words ("Queued" clock, "Reading" loader, "Done · 2 facts" check in grey, "Failed" triangle in amber). The other steps stay in the `<ol>`, visually hidden, so a screen reader still hears all three in order with `aria-current="step"`. The reason and **Retry** go under the chip.
- **The Documents table has comfortable rows**: 16 px cells, more padding, header words in ink. The file name is a semibold link with an icon of its kind (picture for PNG and JPG, page otherwise) and an "Opens in a new tab" tip. The external-link icon is gone; the hidden "Opens the file in a new tab." description stays.
- **The upload panel is a drop zone that is the real file input**, stretched transparent over a rounded, softly teal area with an upload icon in a round badge, "Drop a PDF, PNG or JPG here, or browse" and the limits in small text (tied to the input by `aria-describedby`). A click anywhere opens the picker, Tab reaches it, and the zone shows its focus ring. Then Document type, Document date and the Upload pill. Validation, errors, drop and focus are unchanged.
- **One tooltip, `Tip`.** The shell's `ChromeTip` moved to `components/Tip.tsx` and serves the shell, the rail and the workspace: a white bubble on hover and keyboard focus (`:focus-visible`, so a mouse click leaves no tip), after a short delay unless motion is reduced. `aria-hidden` by default; `names` keeps the words for an icon that labels a value.
- **The other tabs take the same rules.** Facts: 16 px rows 48 px tall, 16 px group headings and detail, the quote and forms as rounded cards with no edge, the page chip a grey pill, Previous and Next as round icon buttons named "Previous" and "Next" whose tip adds the key (K, J) while the keys are on, the undo message a raised pill with a round dismiss button and its tip. Approve, Correct and Reject keep their words, since each changes the record. The source viewer's page arrows get tips with their keys. Possible conflicts and the Timeline: 16 px rows. Behaviour, shortcuts, focus and announcements do not change.

## Rejected
- **Keeping the work strip and dropping the tab badges.** The tabs are where a nurse acts, and the badge already says the count in words to a screen reader.
- **Folding the strip's words into the header as a sentence** ("4 facts to review, 2 conflicts"). It repeats the tabs a few centimetres away, which is the confusion being fixed.
- **Icon-only identity with no hidden words.** "SYN-00006" or "Female" might be guessed, but a birth date beside an icon alone is not clearly a birth date to a screen reader, and NIST wants each field labelled.
- **Focusable identity chips so the tip shows on keyboard focus.** A tab stop on static text adds three stops per screen for words a screen reader already hears.
- **"Not recorded" as a red pill.** Red means a known risk; nothing is known here. Amber says look before you prescribe.
- **Keeping the dashed AI edge on tab counts.** On a 24 px number it read as a spinner; the tint and the tab's words carry the meaning there. Facts' own status pills keep the dashed edge.
- **A dashed drop zone, as most apps draw.** A dashed edge means model output in this app (`ymarwaha/020`, `sbhargava24/023`); a solid teal-tinted edge with an upload icon says "drop here" without borrowing it.
- **Hiding the file input and opening it from a styled button.** A second control with its own name; the input over the zone keeps one control, native keyboard and drop.
- **Icon-only Retry and review decisions.** Retry is the one way to recover a failed reading, and Approve, Correct and Reject change the record; their words stay so the consequence is never behind a hover. Previous, Next and dismiss only move or close, so an icon with a tip is enough.
- **A three-step progress bar in the status cell.** It is three marks for one fact; the chip says the step in words, and the list keeps the steps for screen readers.
- **A tooltip library.** One small CSS-shown bubble covers every use; a library would bring portals and its own focus rules for words that never need interaction.

## Documents tab layout
A later pass on the same design, after the first look at the Documents tab: the table sat beside a tall upload panel that was open all day for a rare task, and the header took a third of a laptop screen before any work began.

- **The header is compact.** The breadcrumb stays small above; the name (20 px), the identity chips (28 px, 14 px icons) and the allergy pill share one line where they fit and two tight ones where they do not. No divider, 8 px of padding. The allergy words stay on screen: it is a safety line, so it is tightened and never hidden. The hidden status line and every `aria` stay. This replaces the "name at 32 px" and "hairline at the foot" bullets above.
- **One full-width "Documents" card** replaces the 8/4 column split. Its header row holds the title with a grey count and, on the right, an **Upload document** pill button with an upload icon.
- **The upload form opens inline** at the top of the card when that button is pressed, in an inset teal panel: a slim horizontal drop zone strip (a solid edge, never dashed, since dashed means model output), then Document type and Document date side by side (stacked on a phone), then **Upload** and **Cancel**. Focus moves to the file input on opening. The header button is hidden while the form is open, so there is one way to close it, **Cancel**. After a successful upload, or on Cancel, the form closes and focus returns to **Upload document**. A refused upload keeps the form and puts focus back on **Upload**.
- **A file dropped anywhere on the card** shows a teal "Drop to upload" overlay and opens the same form with that file selected, so a drop, the strip and the empty zone all end in one form, one validation (`problemWith`, on **Upload**) and one request. Drags that carry no file are ignored.
- **Table columns:** Document (a badge with the file-kind icon, the name as a bold link, the document type muted on a second line), Date, Uploaded by, Status (the `DocumentPipeline` chip, unchanged, with Failed's reason and **Retry**), and a trailing cell of round icon buttons with a `Tip`: **Open original in a new tab** for now. The separate Type column is gone. The Document column sorts by name; the type is no longer sortable, since it sits under the name and a nurse looks for a file by its name or date.
- **The empty state is a drop zone,** large and centred, that invites the first upload (the real file input, stretched transparent over it). Choosing or dropping a file opens the form with it, in the zone's place.

### Rejected
- **A modal for the upload.** The form is short and the nurse wants to see the list while filling it; a dialog hides it and adds focus trapping for no gain.
- **Uploading at once on drop.** The type and date would be skipped or guessed; one more click on **Upload** costs little and keeps the date a person's choice.
- **Keeping the right-hand panel and only slimming it.** It still holds a third of the width for a task done a few times a week, and the table needs the room for the status chip.
- **A dashed drop strip, as most apps draw.** Already rejected above; the strip and the empty zone keep a solid teal edge.
- **A separate drop target per place (strip, zone, card) each with its own handler.** Three copies of the file checks; the card's one handler and `choose` are the single path.
- **Keeping the Type column, or a sortable type under the name.** An extra column pushed Status to the edge at 1280 px, and a second sort control in one cell is hard to find. Dropping type from the sort is the cost.
- **Hiding the header button instead of the form's Cancel, or a toggle button.** A button that says "Upload document" and closes the form is misleading; hiding it keeps one meaning per control.
- **Hiding columns on a phone.** Uploaded by and Date are record data; at 375 px the table scrolls sideways inside the card, as before, with the document column first.

## Consequences
- `components/Tip.tsx` and `components/CountPill.tsx` are new shared components; `TabNav` takes an optional `icon`; `.has-tip`, `.tip` and `.count-pill` live in `components.css`, and `index.css` keeps only the collapsed rail's tip rule.
- Tests changed: `PatientWorkspace.test.tsx` reads counts from the tabs (`count-pill--<tone>`), checks the Summary tab's status and that no work strip is left; the Failed test clicks the Documents tab; `DocumentsPage.test.tsx` reads file names from `.documents-table__name`, since the cell now holds the tip.
- `026`'s hand-check note in `docs/accessibility.md` still applies: the header and tabs need checking again by hand.
- `DocumentsPage.test.tsx` opens the form with **Upload document** before choosing a file, expects focus on that button after an upload, and adds tests for Cancel, a drop on the card, a drag with no file, the original-in-a-new-tab button and the empty state's drop zone.

## Facts tab declutter and the reading view
A later pass on the Facts tab: every fact showed three columns (status, decided, source) and a long provenance line, the groups could not be put away, and the source page was small and hard to read.

- **A filter over the list**: a segmented control, **Waiting for review** / **Verified** / **All**, each with its count (`aria-pressed` buttons in a group named "Show facts"). It starts on Waiting when anything waits, otherwise All, and is kept for the session (`sessionStorage` key `careloop.factFilter`). A fact decided under Waiting stays listed, with its Undo, until the filter changes, so a decision never makes the row jump away. An empty filter says so and offers **Show all facts**. J/K and "Fact N of M" follow the rows shown.
- **Collapsible kind groups**: each heading is a disclosure button (`aria-expanded`, `aria-controls`) with a chevron, the kind and its count once. How many wait follows as quiet words ("Diagnoses 5 · 3 waiting") only when that is a different number; an earlier draft put a waiting pill after the count, which read "Diagnoses 4 4" under the Waiting filter.
- **Slim rows**: a 28 px round status icon (the AI tone keeps its dashed outline) whose words, reviewer, date and source show in a naming `Tip`; then the value. The Decided and Source columns are gone. The open fact's detail has one muted source line, "file · page N · provenance" (`provenance()` in `factCardParts.ts`).
- **The keyboard-shortcuts toggle is an icon button** with hidden words and a tip.
- **The source viewer has one toolbar row**: the Facts tab's document picker (`leading`), **Open the original**, **Jump to quote**, the page arrows and menu, then **Smaller text** / **Larger text** and **Expand page**, all round icon buttons with tips. Ctrl or Cmd with + and − (0 resets) size the page text while focus is inside the viewer, from 87.5 % to 200 %.
- **Expand page opens a reading view**: the same viewer in a native modal `<dialog>` nearly the size of the window (full screen on a phone), the page at 18 px base, the quote still marked, every toolbar control there. The browser keeps focus inside it; Escape or **Collapse page** closes it and focus returns to **Expand page**. It fades in unless motion is reduced. The card shows "The page is open in the reading view." meanwhile.

### Rejected
- **Approve, Correct and Reject in a bar inside the reading view.** It was offered as optional. The decision controls and their shortcuts live with the fact list, and copying them into the dialog would mean a second set of handlers and focus rules for the same decision; closing the view is one key. Left for later if reviewers ask.
- **A side panel or a wider column instead of a dialog.** It squeezes the fact list, and the page still competes with it; a modal view gives the page the whole window only while it is wanted.
- **The browser's own zoom.** It enlarges the whole app, not the page; Ctrl/Cmd + and − are taken over only while focus is in the viewer.
- **A count pill and the total both on the group heading.** Two numbers side by side read as one repeated number.
- **Hiding decided facts at once under Waiting.** The row and its Undo would vanish mid-thought.

### Consequences
- `SourceViewer` takes `leading` and holds the text size and the reading view; `SourceViewer.test.tsx` covers both. `FactCard`, `ReviewActionBar` and `FactReviewPage` tests follow the new rows, filter and groups.


## Facts tab layout, second pass
After the declutter, the Facts tab still looked unorganised: the source card opened with a title line and a toolbar of nine controls in one wrapping row, the facts card had its count, a duplicate "3 waiting for review", the filter chips and a footnote on three rows, and a separate, large Evidence search card sat under the list, so the right column was long and the left short.

- **The source viewer's title is its document picker.** The "file · page N" line is gone from the screen; the card's name stays as a hidden heading, so screen readers and tests still find the region by it. With several documents the picker is the title (wider, bold, a soft tint and no edge); with one, the toolbar starts with the file name in bold, and with the page when no page control carries it (the Conflicts tab).
- **One toolbar, in groups.** The title takes the row's start. At its end sit three groups with a hairline between them and no edges on the buttons: the page control ("‹ 1 / 3 ›", the number being the Page menu, still named Page), the text size (− and +), and Jump to quote, Open the original and Expand page. Every button is a quiet round icon with a `Tip`. The row wraps the groups under the title on a narrow card.
- **The viewer fills the screen.** From 1024 px the source column is sticky under the banner and as tall as the screen has left, the page text scrolling inside it, so both columns start and end level. The columns are 6 and 6 of 12 (were 5 and 7), so the toolbar fits one row from about 1280 px; below that it uses two tidy rows. Under 1024 px they stack, viewer first, the text capped at half the screen.
- **The facts header is one row.** "Extracted facts (N)", an info icon, the filter chips and a search icon button. The "N waiting for review" sentence is gone, since the Waiting chip says it. The chips show "Waiting (3)", "Verified (5)" and "All (8)" and keep their full names for screen readers ("Waiting for review (3)"). The footnote is now the info icon's tip, and its words are the icon's name (`Tip` with `names`), so the rule is still in the text.
- **Evidence search is a panel, not a card.** A **Search documents** icon button ends the header row. It opens the search at the top of the facts panel: the field with the hint as its placeholder, **Search**, a Close button, the "It decides nothing" note as small muted text, then the passages in a list that scrolls inside the panel. Focus moves into the field on open; Close or Escape closes it and returns focus to the button, which is hidden while the panel is open, so there is one way to close it. Keys typed in the panel never reach the A, C, R, J and K shortcuts. When no fact exists yet, the panel sits in a card as the tab's one tool. The component's API gains an optional `onClose`; the request and results are unchanged.
- **The open fact is tighter**: less padding and gaps, the quote the full width of the row.

### Rejected
- **A search field always visible in the header.** It takes a third of the row for a task done now and then and pushes the chips onto a second line; an icon button costs 32 px and opens the same field one click away.
- **A "Search documents" toggle that stays and closes the panel.** A button that says "Search documents" and closes it is misleading, as the Upload document button was (see "Documents tab layout"); hiding it keeps one meaning per control.
- **Keeping the search panel mounted while closed.** It would keep the last results on reopening, but a hidden form with focus and a live region to manage costs more than typing the question again.
- **Keeping 5 and 7 columns and letting the toolbar wrap.** At 1280 px the title was left with no room and the tools dropped to a second row on every patient; 6 and 6 costs the fact rows some width, which they do not use.
- **Dropping the info icon's tab stop.** `Tip` icons that label values are not focusable (see above), but this one is the only place that says why a verified fact is the one that counts; a sighted keyboard user must be able to read its tip, so it is one tab stop.
- **A segmented control with the full words ("Waiting for review (3)") in the header.** Too wide for one row beside the title and the search button; the first word and the count say it, and the full name stays for screen readers.

### Consequences
- `SourceViewer.tsx` renders its own `<section class="card">` with a hidden heading instead of `Card title`, and the file name or `leading` as its title. Page total is `pageCount` or the highest listed page.
- `EvidenceSearch.test.tsx` covers focus on open, Close and Escape and the stand-alone panel; `FactReviewPage.test.tsx` opens the search from its button and checks it closes with focus returning, that the review keys stay out of it, and the header row; `SourceViewer.test.tsx` covers the title, the "/ N" total and the three groups.
- The Spanish messages in `preferences/messages.ts` are not touched: the Facts tab still says its words inline in English, like the other screens not yet moved there.
- `docs/spec.md` still says Evidence search sits "under the fact list" and that the viewer is "on the right"; it needs a pass.

## Merged with sbhargava24/036

`sbhargava24/036` rebuilt the same Documents tab on main while this branch redesigned it. The merge keeps this branch's layout and takes the parts of 036 that help the nurse act.

### Kept from this branch
- **One full-width Documents card** with the inline upload form, **Upload document** in its header and a drop anywhere on the card. One card is calmer than two columns, and the form already has one path for every way of adding a file.
- **One status chip per row** in `DocumentPipeline`, not the stepper.

### Taken from 036
- **Upload a new copy** on a Failed row, beside Retry (`onUploadAgain`). It opens this branch's inline form with the failed document's type and date filled in, a file hint that starts "A new copy of <file>." and focus on the file input. The page holds the document as `copyOf` and keys the form by it, so asking again while the form is open restarts it; no imperative handle (036's `newCopyOf`) is needed. The form closes after the upload, as every upload here does.
- **A Facts tab link on a Done row with facts**: an arrow icon button with a `Tip` in the last cell, named "See the 9 facts from discharge.pdf on the Facts tab".
- **What reading does** (`READING_STEPS`) as a full-width card under the Documents card, in muted words with plain rules, five across from 1024 px.
- **"No documents yet"** with a sentence pointing at **Upload document** and the drop, replacing the large empty drop zone (`EmptyDropZone` and its CSS are removed). The message hides while the form is open.

### Rejected
- **036's two-column layout with the sticky upload panel and the stepper.** Busier, and the panel duplicates the inline form: two places to upload, and the sticky column taller than a laptop screen.
- **Keeping the large empty drop zone as well as the message.** Two invitations for one action; a drop on the card already works.
