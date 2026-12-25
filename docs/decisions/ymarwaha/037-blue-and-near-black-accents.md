# 037: Interactive accents are blue and near-black, and the AI signal is violet; teal is only the brand's

- **Date:** 2026-12-05
- **Status:** Accepted. Replaces the single teal accent of `sbhargava24/023` and `031`'s teal primary-button hover, and the "AI is slate blue" proposal of `027`; the account panel's own `--account-*` palette from `035` ("Later passes on the shell") is folded into the shared tokens. The colour meanings of `020` (risk red, caution amber, human green, neutral grey) and the AI's dashed edge stand.
- **Checkpoint:** None (a frontend design follow-up)

## Context
The account panel's near-black accents (`035`) looked better than the app's teal, and the user wanted them app-wide, with a clear blue as well. The panel kept a private copy of its colours, so the app had two accent systems. The AI tint was slate blue, which sits close to a blue link.

## Decision
- **Two token families, two jobs.** `--color-primary*` is near-black (`#111827`, hover `#1f2937`, pressed `#030712`; near-white `#f3f4f6`, `#ffffff`, `#d1d5db` with dark text in dark mode): the primary pill, the selected segmented control's fill, the avatar, the account button's icon. `--color-accent*` is blue (`#2159e0`, hover `#1d4ed8`, tint `--color-accent-tint` `#eff6ff`; `#60a5fa`, `#93c5fd`, `#172a4a` in dark mode): links and their hover, the active tab's underline and icon, the selected row's edge and tick, the current rail link's bar and icon, the resize handle's line, the rail search's focus, and the focus ring. Weight says "main action"; hue says "interactive". Components keep using `--color-accent`, `--color-primary`, `--color-row-selected` and `--color-focus`; none needed a per-component override.
- **The selected row is the language row's style.** `--color-row-selected` is now the accent's light tint (was a grey-teal), with a 1 px blue edge and a blue tick, so a selected account language, a focused table row and a selected fact look alike.
- **The focus ring is blue** (`#2159e0`, `#60a5fa` in dark mode), at least 3:1 on every surface and on the selected tint, still 3 px with a 2 px offset. On the dark chrome it is the light grey `--color-focus-on-chrome`. The accent is `#2159e0`, not the common `#2563eb`, because `#2563eb` is 4.13:1 on its own 16% tint, where the patient list's badges set text, and 4.52:1 on the table's header band; this one is 4.6:1 and 5.1:1.
- **The AI tint moves from slate blue to violet** (`--color-ai-*`: text `#5a3d99`, tint `#f1edf9`, edge `#8b72c4`; light violet on a deep violet in dark mode). A blue link or selection next to a slate-blue AI fact would be easy to confuse; violet plus the dashed edge keeps AI output its own signal. This reverts `027`'s proposed move to slate blue, which assumed a teal accent.
- **Teal is the brand's only.** The logo, "Loop", and `--color-brand-loop-ink` (`#0b6878`, `#5ec4d2` in dark mode), the same teal for a light surface: the light rail's "Loop" and the sign-in field's focus line and icon, which keep the sign-in look. The page's faint wash and the rail's tint stay teal as decoration. Red is still patient risk only, amber caution and failed.
- **The account panel uses the shared tokens.** `--account-strong`, `-on-strong`, `-icon`, `-selected-*`, `-hover`, `-badge-*`, `-track`, `-edge` and `-role-bg` are gone; their values now match `--color-primary`, `--color-on-primary`, `--color-row-selected`, `--color-row-hover`, `--color-border`, `--color-ink-muted` and `--color-surface-subtle`. Only `--account-band` and `--account-avatar`, the panel's two gradients, remain.
- **`tokens.test.ts`** adds the pairs for the accent on its tint and on the selected row, the accent's hover, `brand-loop-ink` on the light surfaces, `ink` and `ink-muted` on the tint, the focus ring on the subtle surface and the tint, and the AI border on its tint.

## Rejected
- **One near-black accent for everything.** Links and the focus ring then differ from body text only by an underline, and the selected state is easy to miss. Blue is the colour people already read as "you can click this".
- **Blue for the primary button too.** Two blue shapes (a filled pill and a link) of one hue would not separate the main action from navigation; near-black has weight.
- **`#2563eb` as the accent.** It is the familiar blue but fails AA as text on the 16% tint and the table header band (above). One token serves text and edges, so the darker blue won over splitting it.
- **Keeping the AI tint slate blue.** The two blues would sit side by side on the Facts tab; the dashed edge alone is a thin signal for colour-blind users, and the whole point of colour was a second one.
- **Per-component overrides to make the panel look right.** The point is that a token change reaches every component; the panel's copies were the thing that kept the two systems apart.
- **Recolouring the rail's teal tint and the page wash.** They are decoration, not accents, and carry the brand through the chrome.

## Consequences
- `frontend/src/styles/README.md`, `tokens.css` and `tokens.test.ts` are updated; `components/README.md` calls the citation chip violet.
- Components in `FactReviewPage`, `SourceViewer`, `EvidenceSearch`, `FactCard` and `ReviewActionBar` were not edited here; they read the tokens above, so they pick up the blue accent, tint and violet AI colour automatically.
- Any screenshot in `docs/mockups/redesign/` or the hand-check in `docs/accessibility.md` was made with the teal accent and needs a new look.
