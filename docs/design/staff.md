# Clinicians and nurses · `/patients`

[Existing staff approvals](staff-baseline.md) cover the screens marked Keep current. Preserve those layouts while applying the shared controls.

[Shared navigation and account menu](shared.md#rail)

| Review area | Status |
| --- | --- |
| Worklist, Patients and Saved | Keep current |
| Add patient | Keep current |
| Patient identity and chart navigation | Keep current |
| Documents and upload | Keep current |
| Conflict review, sources and resolution | Keep current |
| Fact review | Keep current |
| Timeline | Keep current |
| Summary | Keep current |
| Patient overview | Keep current |
| [Answer patient concerns in Documents](#inline) | Approved |
| [Document visibility in the patient portal](#panel) | Approved |
| [Evidence search in Facts](#spotlight) | Approved |

## Chart

These rules hold on every chart tab, on top of the shared rule that nothing moves unless the user acts on it.

- **Header.** While the patient and allergies load, the header holds their room. At 70rem and below, birth date, sex and MRN take their own row whatever the name's length. Review allergies keeps its place on Facts, where it is not offered. Tabs reserve room for one count.
- **Refreshing.** Evidence stays on screen while it loads again. Only a fact decision made here, or a failed reload, clears it.
- **News and refusals.** Show them beside or under the button that caused them, never above it. Summary and Patient overview hold a line under their header for them. A writing notice stays, with keyboard focus, when a check on it fails.
- **Closing a source.** Where the dock sits beside the ledger, its place stays, with a line saying what to select.
- **Selection.** Use a tint and a thin ring, so it does not rely on colour. A side stripe means risk or caution, never selection or decoration.
- **Full length.** Show a document's transcription in full, in the app font, under its links to facts and conflicts. No inner scroll box, on the text or on a stacked document list.
- **Stacked.** Where a source or document opens under its list, scroll to it. Beside the list, do not scroll.
- **Repetition.** Name a file, patient or decision once per view. With one document picked, a fact's row gives only its page.

Check positions in numbers at 900, 1060, 1280 and 1440 px.

## Inline

Above the Documents reader, show the count of open patient concerns and one row per concern. Pair the subject, date, patient’s words and source link with a labeled reply field and Send reply. Stack the field beneath its message on narrow screens. Queue separated selection from composition and Review added a confirmation step.

Check that each reply stays with its concern. Reject blank replies and enforce the 1,000-character limit. Prevent duplicate sends, retain drafts on recoverable failure and announce success. Remove the answered row, update the count and keep focus in a useful place when the last row disappears.

## Panel

Place a Patient portal section between the selected document’s header and page preview. Name the visibility state in text and offer the matching action. When hidden, show the staff-only reason, author and date. The other options placed controls on each row or in a separate drawer.

Check that selecting another file updates the entire panel. Identify the affected file before confirming a change. Require a staff-only reason to hide it and explain the portal impact. Confirm restoration. Keep the prior state on failure and allow retry. Preserve the [portal visibility rules](../specs/patient-portal.md).

## Spotlight

Open Search documents from Facts in a focused dialog over the existing inspector. Show the patient name and MRN beside the search heading, focus the query field and list matching passages with dates, filenames and page links. The alternatives placed results inline or beside the selected fact.

Keep the selected fact and scroll position when closing. Escape and Close return focus to the trigger. Check loading, no matches, unavailable search, retry and source-page navigation for both clinical roles. Use the [patient-scoped search](../specs/search.md). Display clinical excerpts as written.
