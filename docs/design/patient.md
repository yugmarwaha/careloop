# Patient portal · `/portal`

[Shared navigation and account menu](shared.md#rail)

| Review area | Status |
| --- | --- |
| [Home](#focus) | Approved |
| [My health](#categories) | Approved |
| [Documents](#cards) | Approved |
| [History](#timeline) | Approved |
| [Messages](#thread) | Approved |
| [Report a concern](#review) | Approved |

## Focus

Keep the patient's name, date of birth and MRN above a three-way section switcher. Show one section at a time. The other options put the overview or recent updates first on a combined page.

- **Health** opens by default with the approved overview and its illustration above the divider, clinician attribution, verification counts, My health link and labeled allergies.
- **Updates** pairs recent documents with clinic replies. Each file opens its source. Link to all documents and messages.
- **Care team** lists names and roles with initials.

Keep the identity visible across switches. Show the selected control visually and programmatically. Keep the controls reachable on a phone and show the appropriate empty state inside each section.

## Categories

Show verification counts, Print and the verification filter above a row of category buttons. Each has an icon, label and filtered count. Do not repeat the count in the category’s own heading. Start with Medicines. Show only the selected category, with the verified entries first, instead of the alternatives of a long page or a list beside an inspector.

Keep the category selected when filtering, including when it has no matches. Keep all five categories accessible on narrow screens. Preserve source links, concern actions, verification and conflict labels, hidden unverified amounts and full print coverage as described in the [portal spec](../specs/patient-portal.md).

## Cards

Arrange documents newest first in a responsive grid that becomes a single column on phones. Each card has a tinted document illustration, date, type, linked filename, uploader and role, processing status and verification count when ready. Keep the concern action in a separate footer. The alternatives were a table and a list with a detail pane.

Allow long filenames to wrap. Verify that the filename opens the correct original and the footer targets that same file. Distinguish upload dates from document dates and keep processing or checking states readable without relying on color.

## Timeline

Show one card per visible document along a chronological line, newest first. Place the date next to the card on wide screens and above it on small screens. Keep the document type, uploader, role, original file link and processing status together. List items directly under each document with their verification details and any disagreement notice. The alternatives used expandable journal rows or a list with a separate reader.

Check that each original link opens the matching document, upload dates are labeled and pending items follow the [portal rules](../specs/patient-portal.md). Show an empty history when there are no visible records.

## Thread

Show waiting and answered totals above a newest-first stack of cards. Each card identifies the item or document and its status. Pair the patient's dated message with the clinic's dated reply, including the responder's name. Show the role only if supplied by the API. Keep both visible without opening an inbox detail pane or expanding a digest row.

Place the status beside the title on wide screens and always below it on phones.

Include links to My health and Documents so patients can start a concern from its source. Test waiting, answered and empty states, long messages and wrapped filenames.

## Review

Open a two-step dialog from “Something looks wrong” on a health item or document. Keep the subject visible throughout. The alternatives sent directly from a single dialog or a side drawer.

1. **Write.** Focus the message field. Start blank for an item and prefill “This is not my document.” for a file. Show the character count, reject blank or over-limit messages and explain that sending does not change the record.
2. **Review.** Show the full message and move focus to the review heading. Edit message restores the text. Only the final send submits. Prevent duplicate sends while waiting.

Keep the heading, subject, message box and buttons in the same place across both steps, validation, sending and refusal. Reserve room for the longest refusal, and let a long message in Review grow the dialog downward only. The sent acknowledgement takes the space of the action it replaces.

Check that cancellation returns focus to the trigger. Preserve text on failure and allow retry. On success show the dated acknowledgement on the correct subject and make the new waiting message available in Messages.

## Shared checks

Mark quotes and record disagreements with a tinted panel, without a side stripe. Show **Not yet verified** in the caution color on Home and My health.

Use the [approved account controls](shared.md#preview). Test keyboard navigation, both languages and themes, narrow screens, loading, empty data, failure and retry. Keep the portal disclaimer and all existing access and verification rules.
