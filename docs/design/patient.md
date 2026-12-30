# Patient portal · `/portal`

[Shared navigation and account menu](shared.md#rail)

| Review area | Status |
| --- | --- |
| [Home](#focus) | Approved |
| [My health](#categories) | Approved |
| [Documents](#cards) | Approved |
| History | Open |
| Messages and concerns | Open |

## Focus

Keep the patient's name, date of birth and MRN above a three-way section switcher. Show one section at a time. The other options put the overview or recent updates first on a combined page.

- **Health** opens by default with the approved overview, clinician attribution, verification counts, My health link and labeled allergies.
- **Updates** pairs recent documents with clinic replies. Each file opens its source. Link to all documents and messages.
- **Care team** lists names and roles with initials.

Keep the identity visible across switches. Show the selected control visually and programmatically. Keep the controls reachable on a phone and show the appropriate empty state inside each section.

## Categories

Show verification counts, Print and the verification filter above a row of category buttons. Each has an icon, label and filtered count. Start with Medicines. Show only the selected category, with the verified entries first, instead of the alternatives of a long page or a list beside an inspector.

Keep the category selected when filtering, including when it has no matches. Keep all five categories accessible on narrow screens. Preserve source links, concern actions, verification and conflict labels, hidden unverified amounts and full print coverage as described in the [portal spec](../specs/patient-portal.md).

## Cards

Arrange documents newest first in a responsive grid that becomes a single column on phones. Each card has a tinted document illustration, date, type, linked filename, uploader and role, processing status and verification count when ready. Keep the concern action in a separate footer. The alternatives were a table and a list with a detail pane.

Allow long filenames to wrap. Verify that the filename opens the correct original and the footer targets that same file. Distinguish upload dates from document dates and keep processing or checking states readable without relying on color.

## Shared checks

Use the [approved account controls](shared.md#preview). Test keyboard navigation, both languages and themes, narrow screens, loading, empty data, failure and retry. Keep the portal disclaimer and all existing access and verification rules.
