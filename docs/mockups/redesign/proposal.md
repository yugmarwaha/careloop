# CareLoop frontend redesign: proposal

Status: proposal for the client, nothing built. Mock-ups: `mockup-patient-list.html` and `mockup-facts.html` in this folder (1440 px, real synthetic data from `data/labels.json`). Research record: `docs/decisions/ymarwaha/027-redesign-research.md`. The contract every screen keeps (routes, states, names, focus moves) is [`contract-audit.md`](contract-audit.md); nothing below changes a route, an API call or an accessible name unless it says so under **Contract changes**.

Direction: a clinical command center. The chrome is dark and still, the work area is light and dense, and colour appears only where a clinician must look: an allergy, a conflict, an AI value nobody has checked.

## 1. What the research says, and what we take

Ten design systems were measured with `getComputedStyle` on 2 Dec 2026, and clinical guidance was read (sources in record 027). The findings that set the design:

| Finding | Source | What CareLoop does |
|---|---|---|
| Data tables use 14 px cells, hairline row rules, no zebra, no outer shadow, and a header told apart by weight or a grey band. Rows: Primer 37 px, USWDS 39, Carbon 40 (md), Vercel 47, Atlassian 48. | Primer, USWDS, Carbon, Vercel, Atlassian, Stripe | 40 px rows, 36 px sticky header on a grey band, 1 px rules, no zebra. |
| Status is always a tint, a strong same-hue text, an icon and a word; one saturated colour only for what needs action. | Primer, Atlassian lozenge, Carbon tag, CMS badge | `.status`: 14 px, radius 4, icon + word on a pale tint. Zero counts are a plain "0". |
| Only critical messages interrupt; slim notices for dense screens. | USWDS alerts | Red alert only for high-risk conflicts; the others are inline and quiet. |
| A focus style that cannot be mistaken for a status colour. | NHS (yellow), CMS (magenta) | Focus is the accent teal, 3 px, 2 px offset; no status uses teal. |
| A quiet weight ladder (510 / 590) gives hierarchy without bold. | Linear | Weights 400, 500, 600 only; size and weight carry hierarchy, never colour. |
| `tabular-nums` set on the cell itself. | Vercel | `font-variant-numeric: tabular-nums lining-nums` on `body`. |
| Wrong-patient error is a critical use risk; identity sits in a fixed, reserved area on every screen. | NISTIR 7804-1 s.6 | A sticky patient banner across every workspace tab. |
| Four allergy states, never abbreviated; "No known allergies" only when a clinician recorded it. | NHS CUI banner PAB-0064 to 0072, ISMP 33-34 | Red band for known allergies; "Allergies not recorded" (neutral) when no allergy fact exists. |
| Side-by-side lists were associated with fewer reconciliation errors (3 % against 11 %, two different EHRs). | Horsky et al., JAMIA 2018 | Source left, facts right, the quote highlighted on the page. |
| Doses: leading zero, no trailing zero, space before unit, amount and unit bold, drug and dose on one unbroken line. | NHS CUI medication line, ISMP | One dose formatter; `amlodipine **2.5 mg**, oral, once daily`. |
| Tiered alerts raise compliance (29 % vs 10 %); alert text is signal word + hazard + instruction + consequence. | Paterno 2009, Phansalkar 2010 | Three tiers by word, shape and colour: Danger (red octagon), Warning (amber triangle), Note (grey circle). |

## 2. Design tokens

All colours are hex, so `frontend/src/styles/tokens.test.ts` can keep reading them. Every token below replaces the current `tokens.css`; the legacy `ok`, `warn`, `bad`, `info`, `system` sets go.

### Colour

| Token | Hex | Meaning |
|---|---|---|
| `--color-ink` | #17212E | Text and headings |
| `--color-ink-muted` | #4A5768 | Labels, metadata |
| `--color-page` | #F4F6F8 | Page behind panels (cool near-white) |
| `--color-surface` | #FFFFFF | Panels, inputs, the banner |
| `--color-surface-subtle` | #EDF0F3 | Table header band, the source "desk" |
| `--color-row-hover` | #F3F6F9 | Row hover |
| `--color-row-selected` | #E6EEF2 | Selected or focused row (with a 3 px accent edge) |
| `--color-border` | #D3D9E0 | Decorative rules |
| `--color-border-control` | #7B8796 | Input and button edges, header underline |
| `--color-chrome` | #142030 | The darkest navy: the primary button, the avatar's hover (top bar and rail before decision `ymarwaha/031`) |
| `--color-chrome-tide` | #2A6673 | The teal end of the chrome's gradient, from `--color-sign-in-deep` #1B3A4F (decision `ymarwaha/031`) |
| `--color-on-chrome` | #FFFFFF | Text and icons on chrome |
| `--color-focus-on-chrome` | #6CC6D4 | Focus ring and active edge on chrome (same hue as the accent) |
| `--color-accent` | #0B6878 | The one accent: links, focus, selection edge, a primary button under the pointer |
| `--color-accent-hover` | #08525F | Accent pressed |
| `--color-on-accent` | #FFFFFF | Text on the accent |
| `--color-primary / -hover / -pressed / on-primary` | #142030 / #0B6878 / #08525F / #FFFFFF | The primary button: navy, teal on hover, darker teal pressed (decision `ymarwaha/031`) |
| `--color-risk-text / -bg / -border / -strong` | #9A1C1C / #FCEBEA / #C2453D / #B3261E | Allergy, high-risk conflict (C1 to C3). Nothing else. |
| `--color-caution-text / -bg / -border` | #7A4400 / #FFF2DA / #BC7A12 | Conflict to check, open-conflict counts, Unverified, Failed document, out of date |
| `--color-human-text / -bg / -border` | #1A6A3B / #E7F3EB / #4D9767 | Verified or corrected by a named clinician |
| `--color-ai-text / -bg / -border` | #3A5480 / #EBF0F7 / #6F87B1 | AI-suggested, nobody has reviewed it (slate blue, dashed edge) |
| `--color-neutral-text / -bg / -border` | #4A5768 / #EDF0F3 / #848F9E | Decided or inert: Rejected, Dismissed, Writing… |
| `--color-paper / --color-paper-ink` | #FFFFFF / #22272E | The source page |
| `--color-mark / --color-mark-selected` | #FFEA94 / #FFD84A | Quoted text on the source page; the selected quote adds a 2 px ink outline |
| `--color-disabled-text / -bg` | #56616F / #E4E8EC | Disabled control |

Why a highlighter yellow for quotes when amber means "check": the mark appears only inside the paper page, which is where a clinician would use a highlighter on paper, and it never carries an icon or a word, so it does not read as a status. If the client prefers, the alternative is the AI slate tint (#EBF0F7); it loses contrast against the white paper.

The AI hue moves from violet (decision `020`) to slate blue, as the brief asks. It stays away from the accent: slate #3A5480 is a desaturated blue, the accent is a teal, and AI chips always have a dashed edge and the words "AI-suggested".

Contrast, computed by `contrast.py` (WCAG 2.1 relative luminance), 0 failures. Text needs 4.5:1, UI edges and focus 3:1. Each row becomes a row in `tokens.test.ts`.

| Foreground | Background | Ratio | Need |
|---|---|---|---|
| `ink` #17212E | `page` #F4F6F8 | 14.99:1 | 4.5 text |
| `ink` #17212E | `surface` #FFFFFF | 16.24:1 | 4.5 text |
| `ink` #17212E | `subtle` #EDF0F3 | 14.19:1 | 4.5 text |
| `ink` #17212E | `hover` #F3F6F9 | 14.97:1 | 4.5 text |
| `ink` #17212E | `selected` #E6EEF2 | 13.82:1 | 4.5 text |
| `ink-muted` #4A5768 | `page` #F4F6F8 | 6.79:1 | 4.5 text |
| `ink-muted` #4A5768 | `surface` #FFFFFF | 7.36:1 | 4.5 text |
| `ink-muted` #4A5768 | `subtle` #EDF0F3 | 6.43:1 | 4.5 text |
| `ink-muted` #4A5768 | `selected` #E6EEF2 | 6.26:1 | 4.5 text |
| `accent` #0B6878 | `surface` #FFFFFF | 6.43:1 | 4.5 text |
| `accent` #0B6878 | `page` #F4F6F8 | 5.94:1 | 4.5 text |
| `accent` #0B6878 | `subtle` #EDF0F3 | 5.62:1 | 4.5 text |
| `accent` #0B6878 | `selected` #E6EEF2 | 5.47:1 | 4.5 text |
| `on-accent` #FFFFFF | `accent` #0B6878 | 6.43:1 | 4.5 text |
| `on-accent` #FFFFFF | `accent-hover` #08525F | 8.81:1 | 4.5 text |
| `chrome-text` #C5CED9 | `chrome` #142030 | 10.32:1 | 4.5 text |
| `chrome-text-strong` #FFFFFF | `chrome` #142030 | 16.42:1 | 4.5 text |
| `chrome-text-strong` #FFFFFF | `chrome-raised` #1F2E42 | 13.75:1 | 4.5 text |
| `chrome-text` #C5CED9 | `chrome-raised` #1F2E42 | 8.64:1 | 4.5 text |
| `risk-text` #9A1C1C | `risk-bg` #FCEBEA | 7.12:1 | 4.5 text |
| `risk-text` #9A1C1C | `surface` #FFFFFF | 8.21:1 | 4.5 text |
| `caution-text` #7A4400 | `caution-bg` #FFF2DA | 7.14:1 | 4.5 text |
| `caution-text` #7A4400 | `surface` #FFFFFF | 7.91:1 | 4.5 text |
| `human-text` #1A6A3B | `human-bg` #E7F3EB | 5.81:1 | 4.5 text |
| `human-text` #1A6A3B | `surface` #FFFFFF | 6.63:1 | 4.5 text |
| `ai-text` #3A5480 | `ai-bg` #EBF0F7 | 6.65:1 | 4.5 text |
| `ai-text` #3A5480 | `surface` #FFFFFF | 7.61:1 | 4.5 text |
| `neutral-text` #4A5768 | `neutral-bg` #EDF0F3 | 6.43:1 | 4.5 text |
| `neutral-text` #4A5768 | `surface` #FFFFFF | 7.36:1 | 4.5 text |
| `paper-ink` #22272E | `paper` #FFFFFF | 15.02:1 | 4.5 text |
| `paper-ink` #22272E | `mark` #FFEA94 | 12.48:1 | 4.5 text |
| `paper-ink` #22272E | `mark-selected` #FFD84A | 10.86:1 | 4.5 text |
| `disabled-text` #56616F | `disabled-bg` #E4E8EC | 5.11:1 | 4.5 text |
| `ink` #17212E | `risk-bg` #FCEBEA | 14.08:1 | 4.5 text |
| `ink-muted` #4A5768 | `risk-bg` #FCEBEA | 6.38:1 | 4.5 text |
| `accent` #0B6878 | `risk-bg` #FCEBEA | 5.58:1 | 4.5 text |
| `ai-text` #3A5480 | `selected` #E6EEF2 | 6.48:1 | 4.5 text |
| `ink-muted` #4A5768 | `ai-bg` #EBF0F7 | 6.43:1 | 4.5 text |
| `border-control` #7B8796 | `surface` #FFFFFF | 3.65:1 | 3.0 ui |
| `border-control` #7B8796 | `page` #F4F6F8 | 3.37:1 | 3.0 ui |
| `accent` #0B6878 | `surface` #FFFFFF | 6.43:1 | 3.0 ui |
| `accent` #0B6878 | `page` #F4F6F8 | 5.94:1 | 3.0 ui |
| `accent` #0B6878 | `selected` #E6EEF2 | 5.47:1 | 3.0 ui |
| `focus-on-chrome` #6CC6D4 | `chrome` #142030 | 8.34:1 | 3.0 ui |
| `focus-on-chrome` #6CC6D4 | `chrome-raised` #1F2E42 | 6.98:1 | 3.0 ui |
| `risk-border` #C2453D | `surface` #FFFFFF | 4.99:1 | 3.0 ui |
| `risk-strong` #B3261E | `risk-bg` #FCEBEA | 5.67:1 | 3.0 ui |
| `risk-strong` #B3261E | `surface` #FFFFFF | 6.54:1 | 3.0 ui |
| `caution-border` #BC7A12 | `surface` #FFFFFF | 3.54:1 | 3.0 ui |
| `human-border` #4D9767 | `surface` #FFFFFF | 3.54:1 | 3.0 ui |
| `ai-border` #6F87B1 | `surface` #FFFFFF | 3.64:1 | 3.0 ui |
| `neutral-border` #848F9E | `surface` #FFFFFF | 3.28:1 | 3.0 ui |
| `paper-ink` #22272E | `mark-selected` #FFD84A | 10.86:1 | 3.0 ui |
| `chrome-text` #C5CED9 | `chrome` #142030 | 10.32:1 | 3.0 ui |
| `risk-border` #C2453D | `risk-bg` #FCEBEA | 4.32:1 | 3.0 ui |

### Type

- **Family.** IBM Plex Sans for the interface, IBM Plex Mono for MRNs, rule codes and IDs only, IBM Plex Serif for the source page and quotes (it replaces Source Serif 4, which loads from Google Fonts today).
- **Packages** (self-hosted, work offline in Docker): `@fontsource/ibm-plex-sans` (`latin-400.css`, `latin-500.css`, `latin-600.css`), `@fontsource/ibm-plex-mono` (`latin-400.css`), `@fontsource/ibm-plex-serif` (`latin-400.css`), imported once in `main.tsx`. The `fonts.googleapis.com` link leaves `index.html`. The mock-ups link Google Fonts for preview only.
- **Stacks.** `--font-sans: "IBM Plex Sans", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`; `--font-mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`; `--font-serif: "IBM Plex Serif", Georgia, "Times New Roman", serif`.
- **Weights.** Sans 400, 500, 600; Mono 400; Serif 400. Five files, about 100 KB of latin woff2.
- **Scale** (tokens `--text-14` to `--text-32`): 14 table cells, metadata, chips, buttons; 16 body, banner values, alert text, source page; 20 the selected fact's value; 24 the h1 (page title and patient name); 18 the sign-in card's fields, line and button (decision `ymarwaha/029`); 32 sign-in and Page not found only. 12 px is left out: the current floor of 14 px (`docs/accessibility.md`) stays, so the 12 px all-caps label the brief allows is not used anywhere.
- **Line height.** `--leading-prose: 1.5` for body and alert text; `--leading-tight: 1.3` for tables, headings and the banner; 1.6 for the serif source page.
- **Figures.** `tabular-nums lining-nums` on `body`, so every count, dose, lab value and date lines up. Measured in the mock-up, Plex Sans digits are already equal width ("11111" and "00000" are both 42 px at 14 px), so the feature is a guard, not a fix. Mono adds `slashed-zero` for MRNs.
- **Measure.** `--measure: 70ch` on prose and alert text.

### Space, shape, depth, focus, motion

- **Spacing** on a 4 px grid: `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32, `-10` 40, `-12` 48.
- **Sizes.** `--row-height` 40, table header 36, controls 32 (36 in forms), `--topbar-height` 56 (48 before decision `ymarwaha/030`), `--rail-width` 72 (220 expanded, `--rail-width-expanded`; rail items 44, decision `ymarwaha/032`), tabs 44.
- **Radius.** `--radius-sm` 4 px (chips, alerts, inputs), `--radius-md` 10 px (rail items), `--radius-lg` 20 px (cards, panels, tables, the dialog), `--radius-xl` 36 px (the sign-in card), `--radius-pill` for every button (decision `ymarwaha/031`; before it, panels were 6 px and controls 4 px).
- **Borders.** 1 px everywhere; 3 px only for the selected-row edge and the current tab; 6 px for the allergy band's edge.
- **Elevation.** Cards have no border and a soft `--shadow-card` (decision `ymarwaha/031`; before it, panels were flat with a 1 px border). `--shadow-float` (`0 4px 12px rgba(20,32,48,.14), 0 0 0 1px rgba(20,32,48,.08)`) for the citation popover and menus; `--shadow-overlay` (`0 12px 32px rgba(20,32,48,.2)`) for a confirm dialog. Sticky elements use a border, not a shadow; the one exception is the chrome, whose bar and rail cast `--chrome-edge` and `--chrome-shadow` onto the page (decision `ymarwaha/033`).
- **Focus ring.** `--focus-ring: 3px solid var(--color-focus)` with `--focus-offset: 2px`, on `:focus-visible` only. On chrome it switches to `--color-focus-on-chrome`. A focused table row also gets the selected tint and the 3 px accent edge, so the whole row shows focus.
- **Motion.** `--motion-fast: 120ms` for background changes on hover and selection, and the Reading pulse; `0ms` under `prefers-reduced-motion`. Nothing animates on load.

### Icons

Lucide, through `lucide-react`, one import per icon, 16 px (20 px in alerts), stroke 2. Each icon is `aria-hidden` and sits beside its word. The shapes are chosen so a status reads without colour: octagon-alert (danger, allergy), triangle-alert (warning, Unverified, conflict count), circle-dashed (AI-suggested), circle-check (Verified), file-warning (Failed document), loader (Writing…), file-text (citation chip), scan-text (transcribed page). No sparkle, wand or robot icon: the words "AI-suggested" and the dashed edge mark AI output.

## 3. The app shell

```
+----------------------------------------------------------------------------------+
| (o) CareLoop                              [Globe English] (moon) (PN) (log out) |  56 px, chrome
+------+---------------------------------------------------------------------------+
| [=]  |  page content, full width, 24 px gutters, no max width                     |
|Patie-|                                                                            |
| nts  |                                                                            |
| 72px |                                                                            |
+------+---------------------------------------------------------------------------+
```

- **Top bar** (`<header>`, landmark banner; 56 px): the bar and the rail share one gradient laid against the window, from the sign-in backdrop's deep navy into teal, with no line or glow, so the top looks as it does on sign-in (decision `ymarwaha/031`; it replaces the lit navy bar of `ymarwaha/030`). The CareLoop mark and wordmark (link to `/`; a ring-and-heartbeat mark and "Care" white, "Loop" teal, decision `ymarwaha/030`), then the language picker and three round icon buttons, each with a tip on hover and focus: **Dark mode**, the user's avatar (initials; named by `full_name` and role in hidden text; a click opens a panel with name, role and email) and **Log out**. The skip link stays first.
- **Rail** (`<nav aria-label="Main">`, decision `ymarwaha/032`): 72 px of icons by default, each with its words in a tip to its right on hover and focus, or 220 px with icon and words, switched by the **Sidebar** toggle at the rail's bottom (`aria-expanded`, `aria-controls`) and remembered in this browser. Items are 44 px rows; the current one (`aria-current="page"`) has a stronger white wash, semibold words and a brand-teal bar on the rail's edge. Nurse and clinician see **Patients**, and in the wide rail their assigned patients listed under it by name, folded by a chevron (decision `ymarwaha/033`); the admin sees **Users and access**. Under 768 px the rail is a row of icon-and-word tiles under the bar, with no toggle.
- **Main**: `<main id="main" tabIndex=-1>`, a faintly teal page with one soft wash in the top right; it meets the chrome on a straight edge, and the bar and rail cast a crisp 1 px line and a soft 12 px shadow onto it and onto the patient banner, so the chrome floats above the page (decision `ymarwaha/033`, replacing `031`'s rounded corner). Content sits on white 20 px cards with a soft shadow (decision `ymarwaha/031`).
- Signed out (Sign in, Page not found when signed out): top bar with the wordmark only, no rail. On `/sign-in` the bar is clear, with no glow or line, and the sign-in backdrop runs under it to the top of the window (decision `ymarwaha/030`).

## 4. The patient banner

Replaces the look of `PatientHeader`, keeps its contract (h1, breadcrumb, `.patient-header__mrn`, work-strip links, the failed-document status line). Sticky under the top bar on every workspace tab (NISTIR 7804-1: identity fixed while scrolling).

```
Patients / Dominique Kiehn
Dominique Kiehn   Born 8 Jul 1977 (49 y)   Sex Female   MRN SYN-00003      (o 17 to review) (/!\ 1 open conflict) (Summary: none yet)
[#] Allergies  Penicillin V | Mold   Reactions not stated. AI-suggested from discharge_summary.jpg, 4 Sep 2026; not yet verified.   Review allergies
Documents   Facts (o 17)   Possible conflicts (/!\ 1)   Timeline   Summary
```

- **Identity row** in NIST and NHS order: name (24/600, the h1, never truncated), Born date with age, Sex, MRN last in Plex Mono. Labels are 14 px muted, values 16/500; no colons, no mid-dots.
- **Work counts** at the right of the same row: facts to review (AI slate), open conflicts (amber), failed documents (amber, only when above zero), summary status. Counts are never red (Phansalkar: red habituates). Each links to its tab except the open one, as today.
- **Allergy band**, always present, full width, a row of its own so it can never wrap off screen:
  - Known allergies: risk tint, 6 px red edge, octagon icon, the word "Allergies", each allergen with its reaction or "reaction not stated", and where it came from. AI-suggested allergies show here before anyone reviews them, marked "AI-suggested ... not yet verified": hiding an unreviewed penicillin allergy is the worse failure.
  - Allergies not recorded: neutral band, no icon emphasis, "Allergies not recorded. No document read so far lists any." This is what a patient with no allergy facts gets.
  - No known allergies: neutral band with a check, only when a clinician approved a "no known allergies" fact. CareLoop has no such fact kind yet, so this state is not reachable today.
  - Allergies unavailable: neutral band, "Allergies could not be loaded." with **Try again**.
  - Rejected allergy facts never show.
- **Tabs** (`TabNav`): 44 px, current tab with a 3 px accent underline and 600 weight; badges are the same `.status` chips with hidden units ("Facts 17 to review").
- **Loading**: name reads "Patient", the identity values and band show a 1-line skeleton after 300 ms. **Failed**: the error `StateMessage` sits under the banner, tabs still work. **Not found**: the whole frame becomes Page not found.

## 5. Screens

Every list is a dense table with the shared rules: sticky header, 40 px rows, text left, numbers right, sortable headers (a button in the `th`, `aria-sort` on the sorted one), row hover, the whole row clickable with its primary link as the one tab stop, and the row tinted with an accent edge when that link has focus. One primary button per area.

### Sign in (`/sign-in`)

Restyled after the build (decision `ymarwaha/029`, which replaces the look of `sbhargava24/025`): a white card with 36 px corners and a soft shadow, centred both ways in the window on a navy-to-teal gradient backdrop with two soft, static teal glows, which runs under the clear top bar: the CareLoop mark (48 px, recoloured for white), h1 "Welcome back" (32/600) and the muted line "Sign in to CareLoop" (18), then Email and Password (18 px text on 56 px rows), each a 22 px icon (envelope, padlock) beside an underline, with the label visually hidden and repeated as the placeholder, then a wide dark pill **Sign in** inside the card, 40 px clear of its bottom edge (32 px on a phone). No access note, no "remember me", no reset link. The button turns teal on hover and darker teal when pressed. States: sending (button disabled, "Signing in…"), accepted (a green line sweeps along each underline and a tick draws itself in at each field's end, the password's 200 ms after the email's; the button reads "Signed in", a hidden status says so, then after 1300 ms the next page), error (the card shakes once, both underlines and icons turn red with an alert mark at each end, one red line under the password says "That email and password don't match. Try again." as an alert, the password is cleared and focused, typing clears it; nothing green).

### Patient list (`/patients`), mock-up 1

```
My patients                                                         [+ Create patient]
Patients assigned to you. 59 facts to review and 6 possible conflicts are open.
+--------------------------------------------------------------------------------------+
| Patient v                MRN        Facts to review  Possible conflicts  Failed  Summary |
| Charlsie Volkman 79 y.F  SYN-00006   (o 19 to review)      (/!\ 1 open)   1 failed None yet |
| ...                                                                                      |
+--------------------------------------------------------------------------------------+
```

- Columns in the asserted order: Patient (name 600 + "79 y · Female" muted), MRN (mono), Facts to review, Possible conflicts, Failed documents (right-aligned), Summary.
- Sorted by name by default (the contract inserts a new patient in name order). Sort by any column.
- **Create patient** is the page's primary action, top right. It opens the form in a panel above the table (not a modal), focus on MRN.
- States: loading (`StateMessage`, 4 skeleton rows of 40 px after 300 ms), empty (an empty-state panel aligned left: "No patients yet", the sentence, and **Create patient** inside it, the only one on the page), error (`Notice` with **Try again**).

### Documents tab

Two columns: the documents table (7/12) and the upload panel (5/12, right, sticky). Table columns: Document (link, opens the file), Type, Date, Uploaded by, Status (`DocumentPipeline` as three small steps in one 40 px row). Failed rows get the amber triangle and the reason on a second line, with **Retry** in the row; the separate failure notices above the list move into the rows. The upload panel has one primary **Upload**. States: loading skeleton, empty ("No documents yet. Upload the first one with the form."), error notice.

### Facts tab, mock-up 2

```
+-- Source (5/12, sticky) ------------------+ +-- Extracted facts (12) (7/12) -------------------+
| Document [discharge_summary.jpg (9 ...)v] | | Status       Fact                  Decided by   Src |
| discharge_summary.jpg . page 1  Open orig | | Diagnoses 5                                       |
| [scan] The AI transcribed this text ...   | | (v) Verified Essential hypertension P. Nair ... p.1|
| +-------- paper (Plex Serif) ----------+  | | Allergies 2                                       |
| | Allergies                             | | |>(o) AI-sugg. Penicillin V  [#Allergy conflict] p.1|
| | Mold                                  | | |   Allergy / Penicillin V   "Penicillin V" p.1     |
| | [Penicillin V]  <- selected quote     | | |   [#] Danger: allergy and medication  C2 ...       |
| +---------------------------------------+ | |   [Approve] [Correct] [Reject]   Fact 7 of 12 < > |
| [Jump to quote]          Page 1 of 1 < >  | | Medications 5 ...                                 |
+-------------------------------------------+ +---------------------------------------------------+
                                              +-- Evidence search -------------------------------+
```

- **Source left, facts right**, as the brief asks. This reverses decision `024` (list left). The DOM order follows the visual order, so Tab reaches the source first; the facts are one Tab stop per fact after it. Below 1024 px the panes stack, source first, with the paper box capped at 50 vh.
- **Source** is `SourceViewer`: document picker, "{file} · page N", **Open the original, page N**, the transcription note, the page text in Plex Serif on a white sheet over the grey desk, every quote marked, the selected one outlined and scrolled into view inside the box. **Jump to quote**, page select and Previous/Next stay.
- **Facts** are a dense table grouped by kind (Diagnoses, Allergies, Medications, Lab results), not cards. Columns: Status, Fact, Decided by, Source chip. The Fact is the select button (`aria-pressed`). A conflict on the fact adds a red or amber flag beside it.
- **Selected fact** expands under its row: kind and value (20/600), the quote with its chip, the conflict alert (Danger, Warning or Note wording), provenance ("AI-suggested from discharge_summary.jpg on 2 Dec 2026, 8:47 AM. No clinician has reviewed it."), its `AuditTrailStrip`, and the action bar: **Approve** (the one primary), **Correct**, **Reject**, then "Fact 7 of 12", Previous, Next, and Undo after a decision. Correct, Reject and the Unverified confirmation open in this same expanded row. Keys A, C, R, J, K stay as `024` set them.
- **Statuses**: AI-suggested (slate, dashed), Unverified (amber triangle, reasons in the expanded row), Verified (green check, "Verified by Dr. Priya Nair · 2 Dec 2026, 9:12 AM" in the expanded row, "P. Nair · …" in the Decided by column), Corrected (green pencil, the AI value struck through), Rejected (neutral x).
- **Citation chip** "p.1" on every AI-derived value: selects the fact and scrolls the source to its quote; its name is "Source: {file}, page N, for {fact}".
- **Evidence search** stays under the facts, as a panel with its field and **Search**.
- States: loading (skeleton rows in the facts table, "Loading the page…" in the source), empty (both panes replaced by one empty state: "No facts yet. Facts appear here once a document on the Documents tab has been read." with **Go to Documents**, the search panel still shown), error (`Notice` with **Try again**). Nurse: no action bar; the expanded row ends with "Only a clinician can approve, correct or reject a fact."

### Possible conflicts tab

A table of conflicts, ordered as `orderConflicts` does: Severity (Danger red octagon, Warning amber triangle, Note grey circle, with the rule code in mono), Subject, Sources (two file chips), Status (Open, Resolved, Dismissed), Decided by. Selecting a row opens it below the row, as on Facts: the alert text in hazard + instruction + consequence form naming both sources and dates, the two sources side by side (field tables with the differing fields marked in amber with the words "differs from the other source", and each quote in a `SourceViewer`), the history, and the decision area: Note, primary **Mark resolved**, secondary **Dismiss**. Decided conflicts are collapsed rows with **Show** and **Reopen**. The normalization warning is a slim amber notice above the table. Empty: "No possible conflicts" with the sentence about when the rules run.

### Timeline tab

One table, oldest first: Date (tabular, with "(uploaded; no date in the document)" when `dated_by` is upload), Type, Document, then the accepted facts grouped by kind in one cell, each with its Verified or Corrected chip; a document with waiting facts shows an amber "2 facts waiting for review". A vertical rule on the left joins the dates; no dots or cards. Empty: "Nothing on the timeline yet".

### Summary tab

Two columns: the summary (8/12, prose at 16/1.5, capped at 70ch) and Sources (4/12, a numbered table of file and page with **View**). Above the summary: "Written by Gemini, citing 9 clinician-verified facts" in slate with the dashed AI edge, the generated line, then the one primary **Copy to clinic note**, and **Print**, **Generate new summary** as secondary. Every sentence ends in its citation chips. States: none yet (empty state with **Generate summary** for a clinician), writing (neutral notice with the loader, focus held there), failed (amber notice above the last good summary with **Generate again**), out of date (amber notice with the reasons and **Generate new summary**). Print rules stay. Copy-to-chart text gains the patient's name, birth date and MRN at the top (clinical note, 05-clinical).

### Admin (`/admin`)

Page heading "Users and access", then a users table (Name, Email, Role, Status, actions) with **Add user** as the primary; Deactivate is a secondary button in the row and keeps its confirm. Patient access and Recent audit events sit in a right column (4/12): the patient select, then a small staff table with **Remove** (secondary, no confirm today; see questions), and **Grant access** as that panel's primary. Audit events are a table of Time, Actor, Action, Patient. No clinical content.

### Page not found

Left-aligned under the top bar: h1 "Page not found" (32/600), one sentence "The page does not exist, or you do not have access to this patient.", and the link **Go to the start page**. No illustration.

## 6. Contract changes this needs

- Approved shows as "Verified by …" (brief wording). The button stays **Approve** so the asserted names "Approve {name}" hold. See question 1.
- `factText` order for medications becomes drug, dose, route, frequency ("amlodipine 2.5 mg, oral, once daily") per the CUI medication line. Tests that assert "metformin 1000 mg once daily, oral" change.
- The banner needs the patient's allergy facts. `GET /patients/{id}` returns counts only; it needs an `allergies` list (name, reaction, status, document, date), or the workspace calls `GET /patients/{id}/facts` once. The first is one query and keeps the banner on the same request the tests answer.
- Facts tab reads `GET /patients/{id}/conflicts` to flag facts in a conflict. The call exists; the tab does not use it yet.
- Facts become table rows, so `FactCard` and its article-per-fact contract become a row and an expanded row; `ReviewActionBar` moves into the expanded row.
- `tokens.test.ts` pairs are replaced by the table above. Legacy tones `ok`, `warn`, `bad` are dropped, which changes the `status-label--bad` assertion in `components.test`.
- New decision records: font and tokens (supersedes `020` for the AI hue), Facts layout (supersedes `024` for list-left and cards).

## 7. What I rejected, and why

**Fonts.**
- Inter with JetBrains Mono. Inter is the default face of most SaaS products (Linear uses it), so it reads as "startup", and it needs `cv`/`ss` features to tell I from l. JetBrains Mono is a code face, wider than Plex Mono in a 150 px MRN column.
- Public Sans or Source Sans 3. Strong, but they are the US federal look (USWDS), and Source Sans has no matching serif for the source page.
- Atkinson Hyperlegible. Excellent letter distinction, but wide; a 14 px table row fits fewer characters, and there is no mono sibling.
- The system stack (today). Segoe UI on hospital Windows thin clients and SF on Macs differ in width and figures, so a column that fits on one wraps on the other.
- Plex is a risk too: it is IBM's face. The palette, radius and rows here are not Carbon's (no #0F62FE, no 0 px radius, no 48 px rows), so it reads as a type choice, not a copy.

**Palette.**
- An NHS or Epic-style saturated blue accent. It would collide with the slate-blue AI meaning; teal keeps the two apart.
- Violet for AI (decision `020`). The brief asks for slate blue; violet also reads as the "AI gradient" colour the brief bans.
- Red for open-conflict counts (today's `risk` tone). Red on every count trains the eye to ignore it; red now means an allergy or a Danger conflict only.
- A dark work area. Alert guidance asks for dark text on light (Phansalkar 2010), the source documents are dark on white paper, and the printed summary matches the screen.
- A warm cream page. It would make the white paper sheet disappear and is a common template look.

**Layout.**
- Cards for facts (decision `024`) and for patients. They cannot show 12 facts on one screen and break the "dense table" rule.
- A centred, max-width column (today's 1280 px `--page-width`). It wastes a 1440 px monitor and pushes the source below the fold.
- A modal for each conflict or decision. Modals hide the source the decision depends on; the expanded row keeps both in view.
- A permanent left patient list beside the workspace. It splits attention between patients, and ISMP says one record at a time.

## 8. Self-review against generic defaults

I wrote the token plan, then checked it against what a generated "clinical dashboard" usually looks like, and against the mock-ups in the browser. What changed:

- **All-caps labels.** The brief allows 12 px caps labels. The banner uses 14 px sentence-case muted labels instead ("Born", "Sex", "MRN"), which also keeps the 14 px floor.
- **Mid-dot meta strings.** The current header reads "MRN SYN-00412 · 58 y · Male · Born …". The banner uses labelled fields instead. Mid-dots stay only where the contract or the brief sets them ("49 y · Female", "Verified by … · date").
- **Monospace for small labels.** Mono is only for the MRN and the rule code; chips and dates are sans with tabular figures.
- **One radius and one shadow on everything.** Panels are 6 px and flat, controls 4 px; only the popover and dialog float.
- **A KPI tile row** over the patient list ("59 to review", "6 conflicts"). Considered and cut to one sentence under the heading; the table is the dashboard.
- **Arrows on links.** None; external links get the external-link icon instead.
- **One loud element.** The allergy band is the one place the design is loud. The selected fact uses the neutral selection tint, and only the alert inside it is red.
- **Fixes from the browser check.** At 1280 px the source page buttons wrapped and the source opened above the selected quote; at 1440 px the table header slid under the banner and the source title wrapped. Now the page buttons are icon buttons with names, the paper scrolls to the selected quote, the sticky header sits under the measured banner edge, the file name and meta are on two lines, the drug and its dose never break across lines, and the Decided by column uses "P. Nair" to give the Fact column room.

## 9. Mock-up check

Opened both files at 1440 x 900 and 1280 x 800, keyboard-tabbed the patient list and checked the banned list: no chat UI, gradient, blur, emoji, sparkle icon, blob, heavy shadow, hero, feature-card grid, meaningless badge, lorem ipsum; prose capped at 70ch; one accent; every status has an icon and a word. Measured with `getComputedStyle`:

- `body`: IBM Plex Sans 16px/24px, weight 400, `lining-nums tabular-nums`.
- Table cell: IBM Plex Sans 14px/18.2px, row 40 px.
- MRN: IBM Plex Mono 16px (14px in the list), weight 400, `tabular-nums slashed-zero`.
- Source page: IBM Plex Serif 16px/25.6px.
- Loaded faces: Plex Sans 400, 500, 600; Plex Mono 400; Plex Serif 400.
- No horizontal scroll at either width (`scrollWidth` 1425 at 1440, 1265 at 1280).

Known gap at 1280 px: long diagnosis names wrap to two lines, so those rows are 48 px. The data has names up to 45 characters; a shorter Decided by column would need a date without the year.

The counts on the patient list mock-up are illustrative states; names, MRNs, birth dates, facts and quotes are from `data/labels.json` and the documents.

## 10. Review before the build (Samarth, 2 Dec 2026)

Samarth reviewed this proposal and the mock-ups against the brief, the contract audit (`contract-audit.md`) and a check of the clinical sources (record `027`, Addendum). Everything above stands except the changes below, which the mock-ups now show.

Changes:

- **No serif.** The source page and quotes use IBM Plex Sans at 16/1.5, and `@fontsource/ibm-plex-serif` is dropped. The brief names a sans and a mono only; a warm page with serif text is what made the first redesign look like an AI product's own palette; and the transcribed text is not the original typography anyway, which **Open the original** shows. The paper sheet, the "transcribed" line and the page frame already tell the document from the app. One font file fewer.
- **Only the selected quote is filled.** Every quoted passage on the page keeps a 2 px dotted underline in `ink-muted` (7.36:1 on white); only the selected fact's quote gets the yellow fill and outline. With every quote filled, a discharge summary turns into a yellow block and the eye cannot find the one that matters.
- **Decided by drops the time in the table.** "P. Nair · 2 Dec 2026" in the 156 px column, the full "Verified by Dr. Priya Nair · 2 Dec 2026, 9:12 AM" in the expanded row. At 1280 px this gives the Fact column 56 px back, so most diagnosis names fit on one line.
- **Allergies come from the facts the frontend already reads,** not a new field on `GET /patients/{id}`. The banner calls `api.facts(id)` once per patient and keeps allergy facts that are not Rejected; it reloads when the patient's counts change. No backend change before the Dec 8 deadline, and Devansh's API stays as it is. If the call fails, the band reads "Allergies unavailable" with **Try again** and raises no alert, since every tab test's fake server answers 404 to calls it does not expect.
- **Environment tag** read "Local" in `npm run dev` and "Demo" in a production build; removed after the build (decision `ymarwaha/030`).

Answers to the open questions in `docs/ux-redesign.md`:

1. The button stays **Approve** (tests name it "Approve {fact}"); the status words become "Verified by …".
2. Allergies: from the facts list in the frontend, as above.
3. Yes. An unreviewed AI-suggested allergy shows in the red band, marked "AI-suggested … not yet verified". Hiding a penicillin allergy until someone reviews it is the worse failure.
4. No family and given name split before Dec 8. The name shows as stored.
5. Yellow, for the selected quote only.
6. Sorted by name by default (the contract inserts a new patient in name order), sortable by every column.
7. Yes. **Remove** access gets a confirm dialog that traps focus and returns it to the row, because the brief asks every destructive action to confirm.

Contract changes the audit found, beyond section 6:

- The rail's **Patients** link makes `getByRole('link', { name: 'Patients' })` in `PatientWorkspace.test.tsx:49` match twice. The test changes to look inside the Breadcrumb navigation, which is what it means to check.
- The rail and the top bar use no `<ul>` or `<li>`: `TimelinePage.test.tsx:62` counts every list item on the page.
- The banner's labelled fields replace "MRN SYN-00412 · 58 y · Male · Born 2 Mar 1968", so `PatientWorkspace.test.tsx:45` changes with the visible text.
- Open-conflict counts move from the `risk` tone to `caution`, so the `status-label--risk` cells in `PatientListPage.test.tsx:108` become `status-label--caution`.

The type scale keeps 14 px as its floor and leaves out the brief's 12, as section 2 says: `docs/accessibility.md` sets 14 px as the smallest text.

From the measurements in record `027`, Addendum:

- Focus on table rows and cells sits inset (offset -2 px), so the table edge never clips it. A ring drawn as a box-shadow always has a transparent outline with it, for Windows high-contrast mode.
- Rows get a hover tint only when they open something (patients, facts, conflicts), never on read-only tables such as the audit events.
- The whole `thead` is sticky with a solid background, and its `top` is the height of the bars above it.
- Motion is written inside `@media (prefers-reduced-motion: no-preference)`, so a rule someone forgets to wrap never moves.
- Status chips are 24 px tall (20 px inside a tab) with 14 px text, against 20 to 26 px with 12 px on the sites.
