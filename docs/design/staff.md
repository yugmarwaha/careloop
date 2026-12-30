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

## Inline

Above the Documents reader, show the count of open patient concerns and one row per concern. Pair the subject, date, patient’s words and source link with a labeled reply field and Send reply. Stack the field beneath its message on narrow screens. Queue separated selection from composition and Review added a confirmation step.

Check that each reply stays with its concern. Reject blank replies and enforce the 1,000-character limit. Prevent duplicate sends, retain drafts on recoverable failure and announce success. Remove the answered row, update the count and keep focus in a useful place when the last row disappears.

## Panel

Place a Patient portal section between the selected document’s header and page preview. Name the visibility state in text and offer the matching action. When hidden, show the staff-only reason, author and date. The other options placed controls on each row or in a separate drawer.

Check that selecting another file updates the entire panel. Identify the affected file before confirming a change. Require a staff-only reason to hide it and explain the portal impact. Confirm restoration. Keep the prior state on failure and allow retry. Preserve the [portal visibility rules](../specs/patient-portal.md).

## Spotlight

Open Search documents from Facts in a focused dialog over the existing inspector. Show the patient name and MRN beside the search heading, focus the query field and list matching passages with dates, filenames and page links. The alternatives placed results inline or beside the selected fact.

Keep the selected fact and scroll position when closing. Escape and Close return focus to the trigger. Check loading, no matches, unavailable search, retry and source-page navigation for both clinical roles. Use the [patient-scoped search](../specs/search.md). Display clinical excerpts as written.
