# 023: The frontend looks like clinical software: Plex, a cool neutral base with one teal accent, and a dense command-center layout

- **Date:** 2026-12-02
- **Status:** Accepted
- **Checkpoint:** Frontend redesign (`docs/mockups/redesign/`)

## Context

The first round of the redesign (Yug's `ux-redesign.md`, records `ymarwaha/020` and `024`) gave the screens meaning-based colours, but it also picked a warm off-white page, cream quote boxes and Source Serif loaded from Google Fonts. Together they look like an AI product's own brand rather than software a health system would run. Yug's brief and proposal (`docs/mockups/redesign/`) set a "clinical command center" direction instead, and the proposal's section 10 records the changes agreed before the build. The evidence is in `ymarwaha/027`. This record fixes the choices the build follows.

## Decision

**Fonts.** IBM Plex Sans (400, 500, 600) for everything, IBM Plex Mono (400) for MRNs, rule codes and IDs only. Both are self-hosted through `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`, Latin subset, imported once in `main.tsx`: four woff2 files, 86 KB, and no font host at run time, so the app works offline in Docker. Full fallback stacks follow each family. Every number uses `tabular-nums lining-nums` (set on `:root`); Mono adds `slashed-zero`. No serif anywhere: the source page is Plex Sans on a white sheet.

**Palette.** A cool neutral base (`#F4F6F8` page, white panels, `#17212E` ink), a dark navy chrome (`#142030`) for the top bar and rail, and one accent, teal `#0B6878`, used only for primary buttons, links, focus and the selection edge. Safety colours keep one meaning each and always come with an icon and a word: red for an allergy or a conflict that can harm a patient, amber for look-before-you-trust, green for verified by a named clinician, slate blue with a dashed edge for AI-suggested, grey for decided or inert. Every pair is a row in `tokens.test.ts`. The quote highlight is yellow, for the selected quote only; other quotes get a dotted underline.

**Scale.** Type 14, 16, 20, 24 and 32 px; 14 px is the floor, so the brief's 12 is left out (`docs/accessibility.md`). Line height 1.5 for prose, 1.3 for tables and headings; prose capped at 70ch. A 4 px spacing grid, 4 px radius on controls and 6 px on panels, 1 px borders, and shadows only on what floats (popover, dialog). A 3 px focus ring in the accent, inset on rows and cells. Motion only for a state change, at 120 ms, written inside `prefers-reduced-motion: no-preference`.

**Layout.** A dark top bar (wordmark, environment tag, user, role, Log out) and a 72 px dark rail; no maximum content width. A sticky patient banner with identity in NIST order, an allergy band that is always present, and live counts. Every work queue is a dense table: 40 px rows, a 36 px sticky header, sortable columns, the whole row clickable. On the Facts tab the source is on the left and the facts on the right.

**Old token names** stayed as `var()` aliases in `tokens.css` while the screens moved, so every commit left the app drawing in the new palette and the tests green. The screens commit removes them all.

**Screens.** Decided while building each screen:

- Where tests read rows by role (Facts as `article`s, Conflicts as named sections, the Timeline as an `<ol>`), the rows keep their elements and a CSS grid gives them table columns, with an `aria-hidden` row of column labels. The patient list, Documents, Admin and the Summary's sources are real tables.
- Sticky table headers sit under the top bar and, on a patient's tabs, under the sticky banner: the workspace measures the banner and sets `--sticky-top`. A flush card scrolls sideways only under 1024 px, since a scrolling ancestor would stop the header sticking.
- Facts: Next and Previous follow the grouped order on screen, and after a decision the selection moves to the next waiting fact below it. An open Correct or Reject form closes when the selection changes.
- Possible conflicts: open conflicts start expanded and decided ones (resolved or dismissed) collapsed; Show or Hide on each row changes that until its status changes.
- Documents: the table takes 8 of 12 columns and the upload panel 4, stacking under 1280 px, where the table no longer fits beside it.
- Admin: the users table takes 8 columns, patient access 4, and recent audit events the full width under both, as a table. Deactivate and Remove access ask in `ConfirmDialog`, not `window.confirm`. The rail says "Users"; " and access" is visually hidden, so the link's name stays.
- Words: a clinician's approval reads "Verified" in statuses, the Timeline and the Summary ("clinician-verified"), since green means verified by a named person. Names in narrow columns go through `shortName` in `format.ts` ("Dr. Priya Nair" becomes "P. Nair").

## Rejected

- **Inter with JetBrains Mono.** Inter is the default face of most SaaS products and needs character variants to tell I from l (measured on Linear); JetBrains Mono is wider than Plex Mono in an MRN column.
- **Public Sans or Source Sans 3.** They are the US federal look (USWDS), and the app is not a government service.
- **The system stack.** Segoe UI and San Francisco differ in width and figures, so a column that fits on one machine wraps on another.
- **Keeping a serif for the source page (Plex Serif, as the proposal first had).** A warm page with serif text is what made the first round look like an AI brand, the brief names a sans and a mono only, and transcribed text is not the original typography anyway: **Open the original** shows that.
- **Fonts from Google Fonts.** The brief bans a font CDN, and the VM and Docker setup must work offline.
- **A saturated blue accent.** It would collide with the slate-blue AI meaning; teal keeps them apart.
- **Violet for AI-suggested** (`ymarwaha/020`). It reads as the "AI gradient" colour the brief bans.
- **A warm cream page.** It is the look being replaced, and it hides the white source sheet.
- **A 12 px size for small labels.** It would break the 14 px floor in `docs/accessibility.md`.
- **Real `<table>`s for Facts, Conflicts and the Timeline.** The tests read those rows as articles, sections and list items, and the brief keeps the tests. A grid gives the same columns without changing the roles.
- **Sticky headers inside a scrolling card at every width.** `overflow-x: auto` on the card makes it the scroll container, so the header would stick to the card and never move.
- **Next and Previous in API order, and moving to the next fact in API order after a decision.** The screen groups facts by kind, so either would jump around the page.
- **Conflicts collapsed by default.** A possible harm a nurse has to click open to see is easy to miss; decided ones start collapsed because they need no action.
- **Documents table and upload side by side at 1280 px (7 and 5 columns).** The table needs about 720 px for its columns, and 7 of 12 gives 665, so names broke mid-word.
- **Audit events in the 4-column side panel.** Four columns of time, actor, action and patient do not fit in 4 of 12.
- **Keeping `window.confirm` for Deactivate.** It cannot be styled or tested like the rest, and it names neither the user nor what happens; Remove access had no confirmation at all.
- **"Approved".** It reads as a workflow step; "Verified" says a person checked it against the source.
- **Renaming every old token in one commit.** It would touch every page at once; the aliases let each screen move in its own commit.

## Consequences

- `ymarwaha/020` is superseded for the AI hue (violet becomes slate blue) and for the blue `system` tone, which becomes neutral grey: one accent, and Reading is system activity, not a status that asks for attention. The `info` tone name stays for `StatusLabel` and points at the neutral colours.
- `ymarwaha/024` is superseded for the list-left Facts layout and for cards: facts become rows of a table, source on the left.
- The app needs `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` and `lucide-react` (icons, one import each).
