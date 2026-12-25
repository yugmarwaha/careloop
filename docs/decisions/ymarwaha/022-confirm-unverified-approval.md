# 022: Approving an Unverified fact takes a confirmation, and the API enforces it

- **Date:** 2026-12-02
- **Status:** Accepted
- **Checkpoint:** none (patient-safety fix)

## Context
A fact is Unverified when a check failed: its quote is not on the cited page, or its dose, unit or date does not match the quote (`ymarwaha/013`). The Facts tab showed the reasons, but **Approve** accepted it in one click, the same as a verified fact, and the API took the approval with no sign that anyone read them. An approved fact reaches the summary, so a misread dose could reach a clinic note on a single click.

## Decision
- `approve` in `fact_review.py` refuses a fact that `needs_acknowledgement` unless the call passes `acknowledge_unverified=True`. The endpoint takes it as `acknowledge_unverified` in the body (default false) and answers 422 with the reasons in plain words, saving nothing. The check is in the service, not the router, so every caller goes through it.
- `needs_acknowledgement` is one rule: the fact is Unverified, or it has `problems`. The second part covers a rejected or corrected fact whose AI values failed a check: approving it goes back to those values.
- The audit entry of an acknowledged approval adds `acknowledged_unverified: true` and the reasons, so the log shows what the clinician accepted.
- `FactOut` carries `needs_acknowledgement`, so the screen asks the backend's rule instead of copying it.
- On the screen, Approve on such a fact sends nothing. It opens a confirmation in the row, like Correct and Reject, that names the reasons, links the original page and takes an optional note. Focus moves to the reasons, not to **Approve anyway**, so they are read first and a second Enter cannot approve by accident. Opening it is announced in the screen's status region; Cancel puts focus back on Approve (decision `raggarwal24/010`).
- Correct and Reject need no confirmation: a correction's own values pass `check_values`, and a rejection accepts nothing.
- No confidence threshold. Gemini's confidence is its own guess, not a measured probability (`client.ts` says "shown, never used to decide"), and no code compares it with a number, so none was invented here.

## Rejected
- **A frontend-only confirmation.** Anyone can send the request without the screen; the rule must hold at the API.
- **A browser `confirm()` dialog.** It cannot show the reasons in the app's styles or link the original page, and focus handling differs per browser.
- **A checkbox before an enabled Approve button.** Two controls for one decision, and a disabled button gives no reason and takes no focus.
- **Forbidding approval of Unverified facts.** A scanned page's transcription can miss a quote that is really there; the clinician who reads the original must still be able to accept it.
- **Asking for a note.** A required note becomes "ok"; the explicit flag and the reasons in the log are the record. The note stays optional.
- **A confidence threshold.** The number is not calibrated, so any cut-off would be a guess presented as a measure.

## Consequences
- Any code that approves facts on a clinician's behalf (the evaluation approves Pending facts only) must pass `acknowledge_unverified=True` for an Unverified one, which makes the choice visible in the code.
- The deployed app needs this merged before an Unverified fact needs the second step.
