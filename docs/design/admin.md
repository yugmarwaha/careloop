# Administrator · `/admin`

Use the [shared Rail](shared.md#rail) with separate destinations for Users, Patient access and Audit log. Open Users by default.

| Review area | Status |
| --- | --- |
| [Users, account creation and deactivation](#split) | Approved |
| [Patient access grants and removals](#matrix) | Approved |
| [Recent audit events](#table) | Approved |

## Split

Keep a searchable user list beside a detail panel. Show the selected person's name, email, role, status and linked patient where applicable. Add user opens the form in the detail panel. Preserve its contents during validation and return to the list on cancellation. Confirm deactivation with the user's identity visible. Stack the panels on phones and move focus to the selected detail or form.

The alternatives were a directory with modal creation and role groups with a drawer. Check that search handles empty results and long names, a new patient account requires a unique patient, and a successful change updates the list and detail.

## Matrix

Put patient names and MRNs in the first column, with one column per clinician or nurse labeled by name and role. Keep patient identity visible when scrolling sideways. Include the assigned and grant legend. The alternatives were a single patient roster and a list beside a patient detail panel.

A plus grants access to an eligible staff member. A checkmark opens a removal confirmation naming both people and the MRN. Include those identities in the accessible name of each action. Prevent repeat submissions and new grants to inactive staff. Show an error and retry if assignments are unavailable. Never present unknown assignments as unassigned.

## Table

List the newest audit events first. Show UTC date and time, actor, action, affected user and patient with MRN, using a dash for absent values. Allow search and filtering by action. At phone widths, use labeled fields within each row. The alternatives grouped activity by date or opened a separate inspector.

Check result counts, clearing filters, empty results, keyboard navigation and narrow screens. Preserve the [administrator access limits](../specs/access.md) and exclude clinical details.
