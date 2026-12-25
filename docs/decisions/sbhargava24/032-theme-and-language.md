# 032: Dark mode as one token block, and English or Spanish from one messages module

- **Date:** 2026-12-05
- **Status:** Accepted
- **Checkpoint:** None (asked for after the workflow prototypes on the design canvas)

## Context
The workflow prototypes on the design canvas added a light and dark mode and an interface in English or Spanish, and we chose to build both. The app had one light palette in `styles/tokens.css` and every word written inline in the components. Two parts of the app must not change with either choice: a source document is a white sheet as it was printed, and what the clinic wrote (names, medicines, doses, quotes, results, notes) is clinical evidence.

## Decision
- **One module, `src/preferences/`, owns both choices.** `PreferencesProvider` holds the theme and the language, starts from what this browser stored (`careloop.theme`, `careloop.language`), else the system's colour scheme and the browser's first language, remembers each change, and sets `data-theme` and `lang` on `<html>` before paint. It sits in `routes.tsx` around `AuthProvider`, so every screen and every route test has it.
- **Dark mode is a second block of the same tokens.** `:root[data-theme='dark']` in `tokens.css` overrides only colours, and only those that must change: surfaces darken, text lightens, each safety colour keeps its hue and meaning. The paper, its marks, the chrome, the brand and the sign-in backdrop keep their values. The accent becomes a light teal with dark text on it, so one token still serves links and primary buttons. No component CSS changed except the quote underline, which now uses its own paper token (`--color-paper-rule`) because it is drawn on the white sheet.
- **`tokens.test.ts` checks every pair in both themes**, dark being light plus the overrides as the browser applies it, and fails if the dark block names a colour light does not have.
- **Words come from `messages.ts`.** `en` is the shape; `es` has the same keys, which a test checks. Screens read them with `useText()`, which falls back to English with no provider, so a component's own tests need nothing new. Changing a choice uses `usePreferences()`, which throws without the provider so a missing one fails loudly. `ROLE_NAMES` moved here as `roles`.
- **Only the interface is translated.** Names, medicines, doses, quotes, results and notes stay as written in every language.
- **The controls sit in the top bar beside the user**: a native `<select>` for the language, each language named in its own words, and a **Dark mode** toggle button (`aria-pressed`). Signed out, the bar keeps the brand alone (`ymarwaha/030`).
- **Screens move to `messages.ts` one at a time.** This change moves the shell (skip link, rail, user, role, **Log out**) and the admin's role names; a screen not yet moved still shows English in Spanish mode.

## Rejected
- **An i18n library (react-i18next, FormatJS).** Two languages and a few hundred strings do not need plural engines, lazy loading or ICU syntax. A typed object gives a compile error for a missing key, which the libraries give only with extra tooling, and adds no package.
- **Translating clinical text with the model.** A translated dose or quote is a new clinical claim that nobody verified, against the product's rule that only a clinician makes a fact true. The patient sheet plan (`031`) turns down a Spanish sheet for the same reason until a translated sentence has its own check.
- **A separate dark stylesheet, or dark rules per component.** Every colour already goes through a token, so one block covers the app; per-component rules would put the palette in a dozen places.
- **A dark source page.** Inverting a scanned prescription changes how it reads and hides the highlighter marks, so the canvas prototypes kept paper light.
- **Separate link and button tokens for the accent in dark.** It would touch every link and button rule for a case one light teal with dark text already passes.
- **Hindi.** Prototyped on the canvas, then dropped at the user's request: English and Spanish only. It would also have needed a Devanagari font package, since the self-hosted Plex is the Latin subset, which covers Spanish.
- **Keeping the choice on the server per user.** Theme and language belong to the device and the person at it, often a shared clinic computer; no backend change was needed.

## Consequences
A new colour token gets a dark value only if it must change, and its pair in `tokens.test.ts` is then checked in both themes. A new word goes in `messages.ts` in both languages, or the messages test fails. Dates still come from `format.ts` in English; Spanish dates come with the screens that move. The shell's tests that use English names still pass, because tests start in English; a test of a Spanish screen sets the language first.
