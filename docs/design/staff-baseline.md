# CareLoop design review

| Screen | Chosen direction | Status |
| --- | --- | --- |
| Staff dashboard | Rounds | Inline header with patient search, Compare table, Brief expanded row, Quick picks and Rail navigation with inline profile preferences approved |
| Add patient | Single form | Approved. MRN and full name required. Date of birth and sex optional. |
| Individual patient chart | Evidence | Chronology approved. Show dated source excerpts newest first. |
| Patient identity | Profile | Approved. Initials, name, labeled date of birth with age, sex, MRN and a link to compare conflicting allergy sources. |
| Chart navigation | Grouped | Approved. Review, Documents, Facts and Timeline on the left. Summary and Patient overview on the right. Highlight the active section in dark teal. |
| Review conflict | Ledger | Approved. Show newest first with record date, recorded statement and source. Each row opens its source. Keep review status visible. |
| Source viewer | Dock | Approved. Keep Ledger beside the selected document, highlight the linked passage and allow switching sources. Stack on narrow screens. |
| Conflict resolution | Guided | Approved. Choose Conflict resolved or No conflict, then enter a required note and confirm. Reopening requires a reason. |
| Documents | Reader | Approved. Keep the searchable document list beside the selected document. Show processing status, retry options and links to related conflicts. |
| Document upload | Steps | Approved. Choose one file, then check the patient, document type and optional date before uploading. Return to Reader for progress and retry. |
| Facts | Inspector | Approved. Keep the fact list visible beside the selected fact, its source passage and review controls. Require confirmation for unverified approvals. |
| Timeline | Navigator | Approved. Select a date on a horizontal timeline to see verified facts as one plain list, with a source excerpt only when it adds to the fact. Default to oldest first, label upload dates and link waiting counts to Inspector. |
| Summary | Sections | Approved. Group verified facts by clinical category, with dates and quiet numbered links to the supporting passages. |
| Patient overview | Paired | Approved. Show each patient-facing sentence beside its source for staff. Block approval while conflicts remain open or the draft is outdated. |

Rounds puts the patient, issue, source and time on one line of review. Evidence places the relevant source excerpts together for comparison. The examples are synthetic.

In the Brief expanded row, a tint and the turned arrow show that it is open. A short explanation and the Review chart action sit on the left. The latest and prior excerpts appear on the right, each linked to its source document and section. Keep unresolved differences visible.

## Using the workspace

- Worklist shows assigned patients with active work. Patients includes everyone assigned to you. Saved keeps bookmarks in memory until refresh or sign-out.
- Received filters use the latest document upload. The Brief and Review use clinical dates for comparison and leave ties unlabeled.
- Reader previews the first page and pages cited by facts. Open the original for the full file.
- Approval and conflict decisions retain their existing role restrictions. A missing source never substitutes a different patient's data.
