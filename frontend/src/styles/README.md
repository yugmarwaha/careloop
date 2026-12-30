# styles

The design tokens: every colour, type size, space, radius, shadow, focus ring and motion time, as CSS variables on `:root`. Components and screens use the variables, never raw values. Why the look is what it is, and what was rejected: `docs/decisions/ymarwaha/040-clinical-workstation-redesign.md`.

| File | What it is |
|---|---|
| `tokens.css` | The tokens, then the dark block, `:root[data-theme='dark']`, which overrides only colours. `../index.css` imports it. Colours are hex so the test can read them. |
| `tokens.test.ts` | Reads `tokens.css` and checks each pair in its `pairs` list in both themes: 4.5:1 for text, 3:1 for control edges, status edges and focus rings (WCAG 2.1 AA). A new colour pair gets a row there. |

## The system in one page

A clinical workstation: calm, dense, exact. Grey carries the screen, one blue says where to act, and colour beyond that always means something.

- **Surfaces.** The page is `--color-page` (cool grey). Content sits on white cards (`.card`, `--radius-lg` 10 px, `--shadow-card`, a hairline ring rather than a heavy shadow). Insets and table headers use `--color-surface-subtle`. Hairlines are `--color-border`; card and input edges at rest `--color-border-strong`.
- **Navigation.** All signed-in roles share the rail in [Layout.tsx](../Layout.tsx). Its [styles](../index.css) use `--color-surface` with a teal `--rail-ink` and `--rail-tint` for the active destination and avatar. On narrow or short screens the links form a scrollable row below the brand and account button.
- **Accent.** Use `--color-accent` for standard links and selection, `--color-focus` for keyboard focus and `--color-primary` for primary buttons. Check both themes.
- **Meaning.** Each safety tone has one meaning and always comes with an icon and a word: `risk` red (allergy, harmful conflict), `caution` amber (check before trusting: Unverified, Failed, stale, a conflict to check), `human` green (verified by a named clinician), `ai` violet with a dashed edge (AI-suggested, unreviewed), `neutral` grey (decided or inert). Never use them decoratively.
- **Type.** IBM Plex Sans; Plex Mono (`.mono`) only for MRNs, codes and IDs. Body in dense views is 14 px (`--text-14`), metadata 13, overlines and column labels 12 uppercase with `--tracking-label` (`.overline`). Page titles 24, the patient name 20, card titles 14 semibold. Numbers are tabular everywhere.
- **Shape.** Controls 32 px high (`--control-height`), `--radius-md` 6 px; badges `--radius-sm` 4 px; cards 10 px; dialogs 14 px. Buttons are not pills.
- **Space.** A 4 px grid (`--space-1` … `--space-12`). Cards pad 20 px; card headers (`.card__header`) are 52 px rows with a hairline under them; tables are 44 px rows.
- **Motion.** Only under `prefers-reduced-motion: no-preference`; 120–200 ms with `--ease-out`. Nothing moves to decorate a working screen.
- **Words.** Say less. A screen's job is visible at a glance: a title, the work, and short labels. Explanations go in a tooltip, a hint under a field, or hidden text for screen readers, never in paragraphs above the work.
- **Pictures.** Drawn in code as SVG, never bitmaps: `BrandMark`, `EmptyArt` (empty states).

## Shared building blocks

In `../index.css`: `.grid-12` with `.col-4` and `.col-8`, `.muted`, `.small`, `.mono`, `.num`, `.nowrap`, `.plain-list`, `.button-row`, `.overline`, `.visually-hidden`.

In `../components/components.css`: `.button` (`--primary`, `--quiet`, `--small`), `.card` (`--flush`, `--quiet`, `--raised`) and `.card__header`, `.page-heading`, `.field` (styles every input, select and textarea inside it), `.input`, `.notice`, `.tab-nav`, `.count-pill`, `.data-table` (`__num`), `.dialog`, `.tip`, `.segmented` (a filter control: buttons with `aria-pressed`), `.search-box` (an input with its icon), `.skeleton`, `.empty-art`.

Dark mode (`data-theme="dark"` on `<html>`, set by `../preferences/`) changes colours only. The paper of a source page stays white in both themes.
