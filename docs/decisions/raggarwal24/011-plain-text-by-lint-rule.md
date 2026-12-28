# 011: Untrusted text is plain text everywhere, enforced by a lint rule

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** RT8CP2

## Context
`RT8CP2` asks that notes render as plain text. With the conflicts tab merged (`DT4CP8`), every screen was checked. No component renders HTML, and React escapes every string, so notes, page text, quotes, conflict reasons and summary sentences all show as text. Tests guarded some of these and missed others: a fact's note, a conflict's quote and a summary sentence had no test with markup in them. And a future component could set `dangerouslySetInnerHTML` (to bold a matched word, say) without breaking any test.

## Decision
- **The rule is "never HTML", not "safe HTML".** CareLoop never needs markup from a person, a file or the model, so every such string is a React text node.
- **ESLint enforces it for all of `frontend/src`.** `no-restricted-syntax` in `frontend/eslint.config.js` fails on `dangerouslySetInnerHTML`, on `innerHTML` and `outerHTML`, and on `insertAdjacentHTML`. Lint fails on any error in CI, so a new screen cannot bring raw HTML back.
- **A test for each kind of text** puts markup in it and checks that it shows as text and builds no element. The tests cover the Facts tab (note, name, transcribed page), the conflicts tab (note, quote, reasons), the summary (sentence) and evidence search (passage).
- **Where each output shows its source, and how a clinician overrides it, is one table** in `docs/specs/ai-safety.md`, **Human control**, instead of a line in each AI pipeline subsection only.

## Rejected
- **A sanitizer such as DOMPurify.** It would allow some HTML, and nothing in CareLoop needs any. It would also add a dependency whose settings decide what is safe.
- **`react/no-danger` from `eslint-plugin-react`.** A new plugin for one rule, and it does not catch `innerHTML` set on a DOM node.
- **Tests alone.** They cover the strings on today's screens, not a component written tomorrow.
- **Escaping notes in the backend before storing them.** The API is JSON, and **Copy to clinic note** and the audit log would then show `&lt;` to the clinician. Escaping is the renderer's job.

## Consequences
Highlighting a quote in page text, which the Facts tab already does, has to split the text into React elements, as `evidence.ts` does, never build an HTML string. If a screen ever needs rich text, it needs a new record that supersedes this one and a sanitizer chosen there. The rule matches property names, so a local object with an `innerHTML` key would be flagged too; rename the key.
