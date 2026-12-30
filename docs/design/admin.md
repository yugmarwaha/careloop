# Administrator · `/admin`

Use the [shared Rail](shared.md#rail) with separate destinations for Users, Patient access and Audit log. Open Users by default.

| Review area | Status |
| --- | --- |
| [Users, account creation and deactivation](#split) | Approved |
| [Patient access grants and removals](#matrix) | Approved |
| [Recent audit events](#table) | Approved |

## Stillness

Confirm a saved change in a dismissible toast at the bottom right, never in a banner above the content. Put a failed save after its buttons. Give every form field one reserved line, shared by its hint and its error. Buttons keep one width while their label changes. Searching, paging and saving leave the controls and columns where they are.

## Split

Keep a searchable user list beside a detail panel. Show the selected person's name, email, role, status and linked patient where applicable. Add user opens the form in the detail panel. Preserve its contents during validation and return to the list on cancellation. Confirm deactivation with the user's identity visible. Stack the panels on phones and move focus to the selected detail or form.

The alternatives were a directory with modal creation and role groups with a drawer. Check that search handles empty results and long names, a new patient account requires a unique patient, and a successful change updates the list and detail.

## Matrix

Put patient names and MRNs in the first column, with one column per clinician or nurse labeled by name and role. Keep patient identity visible when scrolling sideways. Include the assigned and grant legend. The alternatives were a single patient roster and a list beside a patient detail panel.

A plus grants access to an eligible staff member. A checkmark opens a removal confirmation naming both people and the MRN. Include those identities in the accessible name of each action. Prevent repeat submissions and new grants to inactive staff. Keep every column at a fixed width. While a row saves, show progress inside its button. If a row's assignments are unavailable, show the error and retry in place of its cells. Never present unknown assignments as unassigned.

## Table

List the newest audit events first. Show UTC date and time, actor, action, affected user and patient, using a dash for absent values. Put the MRN on its own line under the patient's name and never break it. Allow search and filtering by action. Explain that filters apply to loaded events beside **Load older events**. In a page narrower than 640 px, use labeled fields within each row. The alternatives grouped activity by date or opened a separate inspector.

Check result counts, clearing filters, empty results, keyboard navigation and narrow screens. Preserve the [administrator access limits](../specs/access.md) and exclude clinical details.
