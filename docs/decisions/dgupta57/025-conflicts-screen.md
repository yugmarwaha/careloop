# 025: The conflicts screen gives every rule one card shape, sends the note as typed, and reloads when someone else decided first

- **Date:** 2026-12-01
- **Status:** Accepted; sending `null` for a blank dismiss note is superseded by `ymarwaha/021`
- **Checkpoint:** DT4CP8

## Context

The Possible conflicts tab (mock-up 5) shows each conflict the rules found and lets a clinician resolve it with a note or dismiss it (`docs/specs/conflicts.md`, Screens). The API was already built (`conflict_review.py`, decision `023`): resolve needs a note and answers 422 in plain words without one, a decision is final and a second one gets 409, and each conflict comes with its one or two facts in the fact review screen's shape. The screen had to choose how a conflict is laid out, who checks the note, what happens when two clinicians decide one conflict at once, and where focus goes after a decision (decision `raggarwal24/010`).

## Decision

- **One card shape for every rule.** Each conflict is a named region with its rule, its subject (the facts' names, each once, such as "penicillin and Amoxil") as an `<h2>`, its status, its facts side by side (one for a C4), its reasons, and its decision or the form. Each fact shows its document and page as a link to the original, its quote, its values in use now, and the generic name and class the rules compared, so a clinician sees why two names matched.
- **The note goes to the server as typed.** The backend's `clean_note` decides that a blank note cannot resolve and says why. The screen shows that message on the note field, with focus there. Dismiss sends `null` for a blank note.
- **A 409 reloads the list.** It means another clinician decided first. The card shows the server's message, the reloaded conflict shows who decided and how, and focus moves to its heading.
- **After a decision, focus moves to the next open conflict's heading**, below the one decided, else the first still open, else the one decided. The heading takes focus from code only (`tabIndex={-1}`). "Resolved: penicillin and Amoxil." is announced in the status region that is always on the page. Any other failure is shown above the buttons, with focus on the button pressed.
- **The buttons name their subject** ("Mark resolved: penicillin and Amoxil"), with the visible words first, so the name contains the label (WCAG 2.5.3).
- **A nurse sees the same cards without the form**, and the counts line says only a clinician decides.
- **`NOTE_MAX` moved to `api/client.ts`**, beside the types, since the fact review screen and this one both need it. `drugClassName` in `facts.ts` writes a class in words.

## Rejected

- **The mock-up's collapsed one-line C4 with a "Resolve…" button.** It needs a second layout and a second open/close state for one rule. One shape is one path to test and audit.
- **Checking for a blank note in the browser too.** The rule and its words would live in two places, and could drift from the backend's.
- **Keeping the form after a 409 and asking the clinician to try again.** The conflict is already decided and the decision is final, so the form could only get 409 again.
- **Focusing the next conflict's note field.** A screen reader would announce "Note, edit text" without saying which conflict; the heading names it, and the note is one Tab away.
- **Reusing the fact review table.** Facts there are one per row; a conflict is about two facts side by side, which a table row cannot show without cramping both quotes.

## Consequences

The screen never decides anything itself: a change to what a decision needs (a note to dismiss, say) is a backend change only. The tab has no count badge yet (the mock-up's "2 open"); `PatientOut.open_conflict_count` from `DT4CP9` can give it one.
