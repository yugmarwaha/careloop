# Redesign brief

Yug's brief for the CareLoop frontend redesign, kept as written so whoever builds it works from the same instructions. `proposal.md` answers sections 1, 2 and 5. Sections 6 to 8 are for the build.

We are redesigning the CareLoop frontend from scratch. Today it looks like a generic AI-chatbot template. It must look like the clinical software a nationwide US health system runs across thousands of hospitals: serious, dense, calm, precise, and trusted, the product a chief medical officer signs a ten-year contract for. If a screen could pass for a startup landing page or a ChatGPT wrapper, it has failed.

It is an original brand. Study real products for craft, but never copy a company's name, logo, colours, icons or layout one to one.

Load the frontend-design skill before you design anything.

## 1. What the app is (read before designing)

CareLoop is clinical record reconciliation. A physician, nurse practitioner or intake nurse opens a patient, uploads scattered outside records (prescriptions, lab reports, discharge summaries), and the AI extracts facts with the exact source quote. The clinician approves or corrects every fact, resolves conflicts between documents (dose mismatch, a drug the patient is allergic to, a lab with no unit), and gets a cited summary to copy into their own chart. The user is busy, tired and legally accountable. Every screen must answer, in under two seconds: what still needs my attention, and where did this come from?

Read: docs/proposal.md, docs/spec.md, docs/accessibility.md, frontend/README.md, frontend/src/pages/README.md, frontend/src/components/README.md, frontend/src/styles/README.md, and the design records in docs/decisions/.

Screens (keep every route, behaviour and API call): SignInPage, PatientListPage, PatientWorkspace with its tabs (Documents, Facts with EvidenceSearch, Possible conflicts, Timeline, Summary), AdminPage, NotFoundPage. Shared parts: Button, Card, Field, Notice, PageHeading, TabNav, StatusLabel, StateMessage, CitationChip, SourceViewer, DocumentPipeline, AuditTrailStrip, Layout.tsx.

Audit every page and component. For each screen, list what it shows, its states (loading, empty, error, polling, read-only by role) and its actions. This list is the contract the redesign must keep.

## 2. Research in the browser (required, before any proposal)

Use your browser tools to study how serious enterprise and public-health software is designed. At minimum, visit and study:

- Public healthcare and government design systems: the CMS Design System (design.cms.gov), the U.S. Web Design System (designsystem.digital.gov), the NHS digital service manual (service-manual.nhs.uk).
- Mature enterprise design systems: IBM Carbon (carbondesignsystem.com), GitHub Primer (primer.style), Atlassian Design System (atlassian.design), Microsoft Fluent 2 (fluent2.microsoft.design).
- Dense, well-crafted data products for table and density craft: public pages and docs of Linear, Stripe's dashboard docs, Vercel's dashboard docs.
- Clinical UI guidance: search for EHR patient banner design, medication reconciliation UI, and clinical alert fatigue design, and read at least two credible sources.

On each site, do not guess, measure. Open dev tools or run JavaScript in the page to read:

- The real font: getComputedStyle(el).fontFamily on body text, headings, table cells and code, plus document.fonts to see which faces actually loaded.
- Body and table font size, line height, letter spacing, weights in use.
- Table row height, cell padding, border colour, header style.
- Spacing scale, border radius, shadow values, focus ring style.
- How status, warnings and errors are shown (colour plus icon plus text?).

Write the findings to docs/decisions/ymarwaha/ as a short research note: one line per site with the measured values and the one idea worth taking from it. Cite each URL. Every design choice you propose later must point back to a finding here or to the clinical domain.

## 3. Design direction

Think "clinical command center": an air-traffic-control screen for a patient's record.

Layout

- App shell: a slim dark navigation rail on the left; a top bar with product wordmark, environment tag, signed-in user, role and Log out. Max content width is none: use a 1440 px clinical monitor fully, stay usable at 1280 px and on a tablet.
- Persistent patient banner across the whole workspace, like an EHR banner: full name, MRN in monospace, age and sex, an always-visible allergy band in red (or "No known allergies" in neutral), and live counts: facts to review, open conflicts, summary status.
- Work queues are dense tables, never card grids: sticky header, sortable columns, 36 to 40 px rows, tabular numbers, left-aligned text, right-aligned numbers, row hover, the whole row a click target with a visible focus state.
- Evidence beside the claim: source document on the left, facts on the right, the quoted text highlighted in the source, and a citation chip on every AI-derived value that jumps to its page.
- One primary action per area. Destructive or irreversible actions are secondary and confirm.

Colour (define as tokens in src/styles, one meaning per hue)

- Neutral base: near-white page, white surfaces, cool grey borders, deep navy or ink for chrome and text. Most of the screen is neutral.
- One brand accent, a confident clinical blue or teal, for primary buttons, links and focus only.
- Safety colours, never decorative: red = allergy or critical; amber = conflict or needs review; green = verified by a clinician; slate-blue = AI-suggested, not yet reviewed. Always pair colour with an icon and a word.
- Every text and UI pair passes WCAG AA; keep the contrast test in src/styles passing and add each new token to it.

Typography (be exact)

- Choose the typeface from your research, not from habit. Strong candidates: IBM Plex Sans with IBM Plex Mono, or Inter with JetBrains Mono. Justify the choice in the decision record.
- Self-host it through the matching @fontsource package (no Google Fonts CDN; the app must work offline in Docker). Import only the weights you use, normally 400, 500, 600.
- Write the full font stack with real fallbacks, for example "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif.
- Turn on tabular figures (font-variant-numeric: tabular-nums) for every table, dose, lab value, date and count. Monospace only for MRNs, codes and IDs.
- A fixed type scale as tokens (for example 12, 14, 16, 20, 24, 32), 16 px body minimum for reading text, 14 px allowed only in dense table cells and metadata. Line height about 1.5 for prose, about 1.3 for tables and headings.
- Hierarchy through size and weight, not colour. No all-caps body text; small all-caps labels only with letter spacing.
- After building, verify in the browser that the chosen font actually renders: check getComputedStyle and document.fonts.check() on body, headings, tables and MRNs, and confirm in the network panel that no font loads from a third-party host. Report the results.

Shape and motion

- 4 px spacing grid. Radius 4 to 6 px. 1 px borders. Shadows only for things that float (menus, dialogs, toasts).
- Motion only to show a state change (a fact approved, a document finished reading), under 200 ms, and off under prefers-reduced-motion.

Icons

- One icon set, consistent stroke width, for example Lucide or Phosphor, imported per icon. Every icon that carries meaning has a text label or an accessible name.

Words

- Plain clinical labels: "Needs review", "Verified by Dr. Lee · 2 Oct 2026, 4:10 PM", "AI-suggested". AI output is always marked as AI-suggested until a human approves it.
- Use the existing formatters (src/format.ts, src/facts.ts) for dates, patients and facts.

## 4. Banned (the AI-slop list)

Chat bubbles or a chat input. Purple or blue-to-violet gradients. Glassmorphism or blur. Emoji. Sparkle or magic-wand "AI" icons. Pastel blob backgrounds. Giant rounded cards with heavy shadows. Centred hero sections and marketing copy. Grids of identical feature cards. Badges with no meaning. Placeholder lorem ipsum. Default browser-looking empty states. Text over 70 characters wide in prose. More than one accent colour. Colour as the only signal. Fonts loaded from a CDN. Font sizes or colours written outside the tokens.

## 5. Propose, then stop

Give me:

- The research summary (sites, measured values, what you took from each).
- The design tokens: colour (hex plus contrast ratio for each pair), type (family, package, weights, scale, line heights), spacing, radius, elevation, focus ring.
- The app shell, the patient banner, and the layout of every screen, with states.
- A visual mockup of the patient workspace Facts tab and the patient list, rendered as real HTML so I can see it.

Wait for my yes before writing code.

## 6. Build on my yes

- Order: tokens and fonts, then shared components, then Layout and shell, then one screen at a time.
- Keep behaviour, routes, API calls, props and accessible names, so the tests keep passing. Change a test only where visible text truly changed, and say why.
- One shared component per concept (table, status chip, citation chip, banner, button). No per-page copies. Pages compose components; pages hold no raw colours or font sizes.
- No dangerouslySetInnerHTML (the lint rule bans it). Untrusted text stays text.
- Keyboard: every action reachable by Tab, focus always visible, the skip link still works, tables navigable, dialogs trap focus and return it.

## 7. Verify like a reviewer, not an author

After each screen:

- npm run lint, npm run typecheck, npm test, npm run build. All green.
- Run the app (npm run dev, backend on port 8000), sign in as a seeded user, open the screen in the browser at 1440 px and 1280 px, and screenshot it in every state you can reach (loading, empty, error, full).
- Put your screenshot next to the reference sites from your research and check it against the banned list in section 4. If any item matches, fix it before moving on.
- Run the font check from section 3 and report the values.

## 8. Keep the repo true

Update every README.md the change makes stale. Write the design decision record in docs/decisions/ymarwaha/ with the options you rejected and why (fonts, palette, layout). Commit per logical change (tokens and fonts, components, shell, then each screen), showing me the files and the message first.
