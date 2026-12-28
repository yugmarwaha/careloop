# Accessibility

CareLoop targets WCAG 2.1 AA. The audit combined keyboard navigation, scripted checks and automated tests. Screen reader testing is still pending.

## Audit results

- **Keyboard:** The first Tab stop skips to the main content. Controls follow reading order and show a 3 px focus ring. No keyboard traps were found.
- **Readability:** Text met the contrast thresholds of 4.5:1 for normal text and 3:1 for large text. Body text was 16 px, with a minimum of 14 px. Status labels use words alongside colour.
- **Labels and feedback:** Fields have visible labels linked to hints and errors. Row actions identify the affected item. Alerts report errors, and live regions report progress and results.

## Focus and navigation

| Workflow | Expected behaviour |
| --- | --- |
| Patients | **Create patient** focuses the MRN field. Cancel returns focus to the button. Saving moves focus to the new patient's name. |
| Documents | **Upload a new copy** focuses the file picker and preserves the document type and date. After upload, focus returns to **Upload**. |
| Facts | After a decision, focus moves to the next pending fact if available. Cancel returns focus to the action that opened the form. |
| Possible conflicts | Source links identify the file and page. Clinicians must enter a note to resolve or dismiss a conflict. Nurses can follow source links in read-only mode. |
| Evidence and summaries | Search reports results through a live region. Focus moves from the generation notice to the completed summary heading. Citations identify the source file and page. |

## Remaining checks

- Listen to the main workflow with VoiceOver or NVDA to verify announcements.
- Test native dropdowns by keyboard and reopen a conflict manually.
- Check reflow at 400% zoom and across phone widths. Only the patient work tiles and document next steps were checked at 375 px.
