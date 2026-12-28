# 024: Create patient is a form on the patient list, and a new patient stays on the list with focus on their link

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** DT4CP7

## Context

The patient list (mock-up 2) lists the user's assigned patients and offers **Create patient** (`docs/specs/patients.md`, Screens). The backend was already built (`POST /patients`, decision `014`): it assigns the creator, upper-cases the MRN and answers 409 when the MRN is taken. Three choices were left to the screen: where the form opens, where the user goes after a create, and how a refusal is shown. Decision `raggarwal24/010` asks that every action that removes its own control move focus to where the work continues and announce its result in a `role="status"` element that is on the page from the start.

## Decision

- **The form opens in a card under the heading**, in place of the **Create patient** button, with focus on the MRN. **Cancel** closes it and gives focus back to **Create patient**.
- **After a create, the user stays on the list.** The new patient is added in name order, the form closes, focus goes to the new patient's link, and the status region says "Ana Ruiz is added and assigned to you." One Enter then opens the workspace.
- **A refusal is shown where it can be fixed.** A blank MRN or name (spaces only) is caught before the request and shown on its field. A taken MRN, the backend's only 409 here, is shown on the MRN field. Each of these puts focus on that field. Any other failure goes in an error notice above the buttons, with focus on the submit button, as decision `010` asks.
- **Date of birth and sex are optional.** The sex select offers "Not known" first, sent as `null`, and then the `Sex` values. The date input's `max` is today, so the backend's future-date check is rarely reached.
- **A second submit is blocked with a ref, not by disabling the button,** so the button can take focus back after a refusal (a disabled button cannot hold focus).
- **`ageAndSex` in `format.ts`** writes "58 y · Male" under the name, and `patientDetails` now builds on it, so the two lines cannot drift.
- **The client call is `api.assignedPatients()`**, since `api.patients()` already reads the admin's `/admin/patients`.

## Rejected

- **Going to the new patient's workspace after a create.** Uploading is the next step, but the app has no focus management across routes, so focus would drop to `<body>` with nothing announced. That breaks decision `010`. Staying puts the user one Enter away, with the result read out.
- **A modal dialog.** It needs a focus trap, Escape handling and focus return, and no other screen has one. The admin screen's **Add user** already opens a form in place.
- **A separate `/patients/new` route.** It costs a route, a guard and a way back, for a form of four fields.
- **Showing every refusal in one notice.** For a taken MRN, the field that needs changing would not be marked invalid or tied to the message (WCAG 3.3.1).
- **The mock-up's Documents and Last upload columns.** No endpoint returns them, and `DT4CP7` does not ask for them. `DT4CP9` adds the open-conflict count and the summary status.

## Consequences

The list never reloads after a create; it trusts the `POST` answer, which has the same shape as a row of `GET /patients`. A column added to `PatientOut` therefore reaches a new patient's row without changes here. The workspace has no focus management on arrival, so a link into it lands on `<body>`, as every tab link does today.
