# 027: The frontend redesign starts from measured design systems and clinical safety guidance

- **Date:** 2026-12-02
- **Status:** Proposed
- **Checkpoint:** Frontend redesign, research step

## Context

The frontend looks like a generic AI-chat template. The client brief asks for clinical software: dense, calm, every AI value marked until a clinician approves it, and every screen answering "what needs me, and where did this come from" at a glance. Before choosing tokens, we measured how mature design systems build tables, status labels, alerts and focus, and read what clinical safety guidance says about patient banners, medication lists and alerts. This record keeps the evidence; the token, type and layout decisions get their own records when they are built.

## Decision

Take one idea from each site below, and follow the clinical rules after them. Values were read with `getComputedStyle` on 2 Dec 2026.

| Site | Measured | Idea taken |
|---|---|---|
| CMS Design System, https://design.cms.gov/components/table/ | Open Sans 16/24; td 16/24, padding 16, 1 px #d9d9d9 rules; th on #f2f2f2, 1 px black under; spacers 4 to 56; radius 2 to 8; focus 3 px #bd13b8, offset 1 | Component tokens that point at shared tokens; a status is a pale tint plus a saturated edge. |
| USWDS, https://designsystem.digital.gov/components/alert/ | Source Sans Pro 16.96/25.44; td padding 8/16, header row 39 px; alerts with an 8 px left bar and 32 px icon; only error and emergency use `role=alert`; slim variant | Only critical messages interrupt; a slim alert for dense screens. |
| NHS service manual, https://service-manual.nhs.uk/design-system/components/table | Frutiger 16; text #212b32 on #f0f4f5; td 19/28; focus is a yellow #ffeb3b fill with a dark underline and a transparent outline for forced colours | A focus style that no status colour can be mistaken for. |
| IBM Carbon, https://carbondesignsystem.com/components/data-table/usage/ | Plex Sans; cells 14/18, th 600 on #e0e0e0; rows 24/32/40/48/64 named; no zebra, no radius, no shadow; tag 12/16, 24 px tall | Named row heights and a grey header band; secondary-grey body text in tables. |
| GitHub Primer, https://primer.style/product/components/data-table/ | th 12/20 600 #59636e on #f6f8fa; td 12/20, 37 px condensed rows; status triplets (tint, translucent border, strong text); radius 3/6/12 | Three tokens per status; one saturated colour only for what needs action. |
| Atlassian, https://atlassian.design/components/lozenge/examples | 48 px rows, th 14/20 700 with no fill (weight only); lozenge 20 px tall, r4, 12/16, sentence case; focus 2 px #4688EC offset 2 | One status vocabulary in sentence case; header told apart by weight alone. |
| Fluent 2, https://fluent2.microsoft.design/typography | Segoe UI; ramp 10/14 to 68/92; MessageBar 14/20, r4, p10/12; danger #B10E1C on #FDF3F4; two-tone focus | Sentence case everywhere, never all caps; 4.5:1 text as a rule. |
| Stripe docs, https://docs.stripe.com/api/charges/object | System stack 14; th 13 500 upper case, no fill; td 14/20, padding 16, 1 px rgb(236,241,246) rules; no zebra, radius or outer border | Hairlines barely darker than the page; separation by space, not boxes. |
| Vercel docs, https://vercel.com/docs/observability | Geist 16/24; td 14/22 with `font-variant-numeric: tabular-nums`; rows 47 px; 1 px rgba(0,0,0,.08) rules; radius 6 | Tabular figures set on the cell itself. |
| Linear docs, https://linear.app/docs/triage | Inter Variable; weights 510 and 590; mono Berkeley Mono; quick transitions 0.1 s (app UI needs sign-in, not measured) | Hierarchy from small weight steps, not bold or colour. |

Across the ten: tables use 14 px cells, rows of 37 to 48 px, hairline rules, no zebra and no outer shadow; status is a word, an icon and a tint; radii stay between 0 and 8 px.

Clinical rules:

- **Patient identity is fixed and reserved.** A wrong-patient error is a critical use risk; name, birth date with age, sex and MRN sit in one area that stays on screen while scrolling (NISTIR 7804-1, 2015, s.6 and 1.1 to 1.5, https://www.nist.gov/document/nistir7804-1werb100615pdf). The NHS CUI banner sets the order and the labels "Born" and "Gender" with no colons (Patient Banner Design Guide v4, HSCIC 2013, https://pacharanero.github.io/nhs-cui/guidance/patient-identification-and-information-entry-and-display/patben/).
- **Four allergy states, never abbreviated.** Known allergies (emphasised, with icon and reaction), "No known allergies" only when a clinician recorded it, "Allergies not recorded" when there is no data, "Allergies unavailable" when the system cannot load them (CUI PAB-0064 to 0072). Allergies with reaction in one consistent place (ISMP Guidelines for Safe Electronic Communication of Medication Information, 2025, items 33 and 34, https://online.ecri.org/hubfs/ISMP/Resources/ISMP_Electronic_Guidelines.pdf). For CareLoop, a patient with no allergy facts reads "Allergies not recorded".
- **Compare side by side.** Grouped side-by-side lists were associated with fewer reconciliation errors, 3 % against 11 % (Horsky et al., JAMIA 2018;25(5):465, abstract only, https://academic.oup.com/jamia/article/25/5/465/4601882); Twinlist highlights only the attribute that differs (Plaisant et al., AMIA 2013, https://pmc.ncbi.nlm.nih.gov/articles/PMC3900136).
- **One dose format.** Leading zero, no trailing zero, a space before the unit, amount and unit bold, drug and dose on one unbroken line; no "U", "µg", "cc" or "QD" (NHS CUI medication line, https://pacharanero.github.io/nhs-cui/guidance/medications-management/medline/; ISMP Error-Prone Abbreviations 2024, https://online.ecri.org/hubfs/ISMP/Resources/ISMP_ErrorProneAbbreviation_List.pdf).
- **Few alerts, tiered.** Clinicians override 49 to 96 % of drug alerts (van der Sijs et al., JAMIA 2006;13(2):138, https://pmc.ncbi.nlm.nih.gov/articles/PMC1447540). Tiering raised compliance from 10 % to 29 % (Paterno et al., JAMIA 2009;16(1):40, abstract only, https://pmc.ncbi.nlm.nih.gov/articles/PMC2605599). Code three levels by word, colour, shape and position, write signal word, hazard, instruction and consequence, and keep red for the highest level (Phansalkar et al., JAMIA 2010;17(5):493, https://pmc.ncbi.nlm.nih.gov/articles/PMC2995688). In CareLoop red is for allergies and high-risk conflicts only, never for counts or AI labels.

## Rejected

- **Copying one system whole** (Carbon, for its Plex type and table rows). The brief asks for an original brand; one idea per site keeps CareLoop's own palette and layout.
- **Measuring live EHR products.** Their UIs need a licence and sign-in, and copying an EHR layout is the one-to-one copy the brief forbids. The NIST and NHS CUI guidance describes the same banner without a product.
- **Taking clinical numbers from abstracts as settled.** Horsky 2018 and Paterno 2009 were read as abstracts; they support the direction, and the records that use them say so.

## Consequences

- The token, type and Facts-layout records that follow cite this one instead of repeating the evidence. They are not written yet. As proposed, the font choice (IBM Plex Sans, Mono and Serif through `@fontsource`) and the move of the AI hue from violet to slate blue will supersede parts of `020`, and the source-left Facts layout will supersede part of `024`.
- NHS CUI may be deprecated; it is used as precedent, not as a standard. The CUI wording, the Joint Commission wording for NPSG.03.06.01 and the tall-man evidence were not checked against their originals.
- Linear's app, Fluent's DataGrid and every site's hover and focus states were not measured.

## Addendum, 2 Dec 2026 (Samarth): the states not measured above, and a check of the sources

Before the build, Samarth measured what the Consequences list leaves out (focus, hover, sticky headers, motion and loaded faces) and checked each clinical claim against its original. Values were read with `getComputedStyle`, `document.fonts` and keyboard Tab for `:focus-visible`, in a separate browser, with no sign-in and nothing accepted.

| Site | Loaded faces | Focus ring | Row hover | Sticky header | Status badge | Motion | Idea taken |
|---|---|---|---|---|---|---|---|
| CMS, https://design.cms.gov/components/table/ | Open Sans 400, 700 | Links: 3 px solid #BD13B8, offset 1. Buttons: transparent outline plus a box-shadow ring | None | None | 26 px pill, 14/400, icon optional | 0 s; reduced-motion rules turn animation off | A ring drawn with box-shadow keeps a transparent outline, so it still shows in Windows high-contrast mode. |
| USWDS, https://designsystem.digital.gov/components/table/ | Public Sans 200 to 700, Roboto Mono 400, Source Sans Pro 400, 700 | 4 px solid #2491FF, offset 0, on links and sort buttons in tables | None | Opt-in: the whole `thead` is sticky, top 48 px under the site header, solid #E6E6E6 | 34 px, radius 2 | 0 s | Make the whole `thead` sticky, solid, with `top` set to the bar above it. |
| NHS, https://service-manual.nhs.uk/design-system/components/table | Frutiger 400, 600 | Yellow #FFEB3B fill, a 4 px dark bar under it, transparent outline | None | None | 26 px, 16/600, radius 0, 1 px border in the text colour | Nothing animates | A tinted tag with a 1 px border in its own text colour reads in greyscale too. |
| Carbon, https://react.carbondesignsystem.com/?path=/story/components-datatable--default (the usage page timed out) | IBM Plex Sans 400, 600 | Sort button: 3 px solid #161616, offset -2 px (inset) | `tr` to #E8E8E8 | Opt-in, `thead` top 0 | 24 px pill, 12/400, icon slot | Row background 70 ms; reduced-motion rules turn it off | Inset the ring on table cells so the table's own edge never clips it. |
| Primer, https://primer.style/product/components/data-table/ | Mona Sans (docs); system stack (Storybook) | 2 px solid #0969DA, offset -2 px | `td` to rgba(129,139,152,.1), on the cells | None | 20 px, 12/500, outline only | Buttons 80 ms | A see-through hover tint layers over a selected or flagged row without hiding it. |
| Atlassian, https://atlassian.design/components/dynamic-table/examples | Atlassian Sans and Mono (variable) | 2 px solid #4688EC, offset 2 | `tr` to rgba(5,21,36,.06), no transition | None | 20 px, 12/400, radius 4, sentence case, border | Buttons 150 ms; all motion written inside `prefers-reduced-motion: no-preference` | Write motion as opt-in, so an animation someone forgets to wrap never plays. |
| Fluent 2, https://react.fluentui.dev/?path=/docs/components-datagrid--docs (the fluent2.microsoft.design DataGrid page is a 404) | Segoe UI 400, 600 | Whole rows take focus: 2 px solid #000, radius 4 | Only on interactive grids, to #F5F5F5; 45 px rows | None | 20 px pill, 12/600, icon slot | 0 s | Hover only where a row does something; the hover itself says the row opens. |
| Linear, https://linear.app/docs and https://linear.app/method (the app needs sign-in) | Inter Variable, Berkeley Mono; `cv01`, `ss03` on body | 1 px, offset 2 (buttons); inset on nav | None | None | None public | 160 ms on buttons; most rules are `no-preference` wrappers | Confirms the rejection of Inter: it needs character variants to tell I from l. |
| Stripe, https://docs.stripe.com/api/charges/object | None loaded (system stack) | 4 px box-shadow rgba(1,150,237,.36) with a transparent outline | None on reference rows | None | Plain coloured text, no pill | 0 s | A flag can be a word with no pill when the row is already dense. |
| Vercel, https://vercel.com/docs/functions/limitations | Geist Sans and Mono (variable) | 2 px solid #0072F5, offset 4 in cells; skip link a double ring | Only `tr.selectable` | None | None on the page | 150 ms on one button; Tailwind `motion-safe` | Hover only on rows marked selectable. |

What changes in the build (proposal section 10 lists them):

- Focus stays a 3 px ring in the accent, as section 2 of the proposal sets; it sits in the band the sites use (2 px product systems, 3 to 4 px government systems), and the heavier government end suits a screen people use all day. On table rows and cells the offset is -2 px. Wherever a ring is a box-shadow, a transparent outline goes with it.
- Hover only on rows that open something (patient list, fact rows, conflict rows), never on read-only tables such as the audit list.
- The whole `thead` is sticky with a solid background, and its `top` is the measured height of the bars above it.
- Motion is written inside `@media (prefers-reduced-motion: no-preference)`, so nothing moves unless it was meant to and the user allows it.
- Badges on these sites are 20 to 26 px with 12 px text. CareLoop keeps 14 px text (the floor in `docs/accessibility.md`), so its chips are 24 px, measured in the mock-up.

Source check. Each claim above was read against its original:

| Claim | Verdict | What the source says |
|---|---|---|
| NISTIR 7804-1, identity in a reserved area | Confirmed, and more specific | Guideline 1 puts the block at the upper left, where it stays when the page scrolls; the order is LAST, First, then birth date with age and gender, then MRN (pp. 42 to 44). |
| Horsky 2018, 11 % to 3 % | Figures confirmed; the cause is not | 41 errors (11 %) on one commercial EHR against 12 (3 %) on the other, over 748 comparisons by 17 physicians. The two systems differ in more than grouping, so the record now says side-by-side lists "were associated with" fewer errors, not "cut" them. https://pmc.ncbi.nlm.nih.gov/articles/PMC7647001/ |
| Twinlist highlights only differences | Partly | Dose and frequency differences are highlighted for drugs classed as similar; the paper does not say "only", and its evaluation was a 20-person pilot. |
| van der Sijs 2006, 49 to 96 % overridden | Confirmed | |
| Paterno 2009, 10 % to 29 % | Confirmed, with a caveat | It compares two sites, not one site before and after tiering. |
| Phansalkar 2010, red only for the top level | Partly | Box 1 asks for three levels coded by word, colour, shape and position, and says red and orange raise perceived hazard. "Keep red for the highest level" is CareLoop's rule, built on that, not the paper's words. |
| NHS CUI, four allergy states; Born before gender | Confirmed | PAB-0064 sets "Known allergies", "No known allergies", "Allergies not recorded", "Allergies unavailable"; PAB-0016 sets the order. |
| ISMP abbreviations | Confirmed | No trailing zero on whole numbers, a leading zero before a decimal point; "unit(s)", "mcg", "mL", "daily" in place of U, µg, cc, QD. |
| Joint Commission NPSG.03.06.01 | Wording confirmed, number changed | Since January 2026 hospitals follow NPG.14.05.01, "The hospital maintains and communicates accurate patient medication information"; other programs keep NPSG.03.06.01. |

One more source, for showing where each AI value came from: Neuse et al., BMC Medical Informatics and Decision Making 2026;26(1), https://pmc.ncbi.nlm.nih.gov/articles/PMC13779612/. An LLM pipeline returned each value with its source citations, which clinicians checked in a source-aware view: median time per patient fell from 9.4 to 3.6 minutes and accuracy rose from 68 % to 89 %. It is 4 clinicians and 20 patients, on research abstraction rather than bedside work, so it supports the citation chip on every AI value but sets no number for CareLoop.
