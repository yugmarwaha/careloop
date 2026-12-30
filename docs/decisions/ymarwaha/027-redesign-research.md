# 027: The frontend redesign starts from measured design systems and clinical safety guidance

- **Date:** 2026-12-02
- **Status:** Proposed
- **Checkpoint:** Frontend redesign, research step

## Context

The brief called for dense queues where clinicians can see what needs attention, which values came from AI and where to verify them. On 2 Dec 2026 we measured ten public design systems using `getComputedStyle`. The [build decision](../sbhargava24/023-clinical-command-center.md) records which proposals shipped.

## Decision

Combine useful patterns while keeping CareLoop's own visual language. The measurements favored 14 px table text, 37–48 px rows, thin separators and status words reinforced by icons and tint. The proposal moved the Facts source left (`024`), introduced Plex and changed the AI hue from violet to slate blue (`020`).

## Rejected

Copying Carbon wholesale conflicted with the brief. Live EHRs required licenses and sign-in. Public guidance offered patient identification precedents without copying a product. Initial readings of Horsky and Paterno relied on abstracts, so neither justified causal claims.

## Consequences

Keep source limitations alongside the findings. NHS CUI is historical precedent and may be deprecated. Tall-man lettering evidence remained unchecked. The full measurement tables and original notes are in Git.

```sh
git show 7b7cf88:docs/decisions/ymarwaha/027-redesign-research.md
```

## Addendum, 2 Dec 2026 (Samarth): the states not measured above, and a check of the sources

Samarth checked loaded fonts, focus, hover, sticky headers and motion with `document.fonts`, computed styles and keyboard Tab in a separate browser without signing in. The table combines both rounds. Linear's app remained inaccessible. The Carbon usage page timed out on the second pass, and Fluent's original DataGrid URL returned 404.

| Public sources | Implication for CareLoop |
|---|---|
| [CMS](https://design.cms.gov/components/table/) | Share tokens across components. Pair shadow focus rings with transparent outlines for forced colors. |
| USWDS [alerts](https://designsystem.digital.gov/components/alert/) and [tables](https://designsystem.digital.gov/components/table/) | Interrupt only for critical events. Keep the full opaque header below the measured bars above it. |
| [NHS](https://service-manual.nhs.uk/design-system/components/table) | Distinguish focus from status and retain visible tag borders in greyscale. |
| Carbon [usage](https://carbondesignsystem.com/components/data-table/usage/) and [example](https://react.carbondesignsystem.com/?path=/story/components-datatable--default) | Name row heights and inset table focus rings to avoid clipping. |
| [Primer](https://primer.style/product/components/data-table/) | Coordinate status text, border and fill. Translucent hover preserves selection. |
| Atlassian [labels](https://atlassian.design/components/lozenge/examples) and [tables](https://atlassian.design/components/dynamic-table/examples) | Use sentence case. Enable motion only under `prefers-reduced-motion: no-preference`. |
| Fluent [type](https://fluent2.microsoft.design/typography) and [grid](https://react.fluentui.dev/?path=/docs/components-datagrid--docs) | Preserve contrast and limit hover cues to interactive rows. |
| [Stripe](https://docs.stripe.com/api/charges/object) | Separate dense rows with space and fine rules. Plain status text can suffice. |
| Vercel [observability](https://vercel.com/docs/observability) and [limits](https://vercel.com/docs/functions/limitations) | Use tabular figures in numeric cells and hover only on selectable rows. |
| Linear [triage](https://linear.app/docs/triage), [docs](https://linear.app/docs) and [method](https://linear.app/method) | Small weight changes create hierarchy. Inter needed variants to distinguish I and l. |

The proposal chose a 3 px focus ring, inset 2 px on cells. Product systems commonly used 2 px and government systems 3–4 px. CareLoop's 24 px chips kept the [14 px text minimum](../../accessibility.md) despite smaller examples.

### Clinical evidence and limits

- **Identity.** [NISTIR 7804-1, pp. 42–44](https://www.nist.gov/document/nistir7804-1werb100615pdf) reserves a fixed upper-left area for surname, given name, birth date, age, gender and MRN. The [NHS CUI banner](https://pacharanero.github.io/nhs-cui/guidance/patient-identification-and-information-entry-and-display/patben/) specifies order and four allergy states. Distinguish known allergies, clinician-recorded absence, missing records and unavailable data. Show reactions consistently ([ISMP 2025, items 33–34](https://online.ecri.org/hubfs/ISMP/Resources/ISMP_Electronic_Guidelines.pdf)).
- **Medication display.** The [NHS medication line](https://pacharanero.github.io/nhs-cui/guidance/medications-management/medline/) and [ISMP 2024](https://online.ecri.org/hubfs/ISMP/Resources/ISMP_ErrorProneAbbreviation_List.pdf) informed the proposal to keep drug and dose together, emphasize amount and unit, include a space before the unit, use a leading zero for decimals and avoid trailing zeroes on whole numbers. Prefer units, mcg, mL and daily over U, µg, cc and QD. The original check recorded the Joint Commission hospital goal changing from NPSG.03.06.01 to NPG.14.05.01 in January 2026, with the earlier number retained for other programs.
- **Comparison.** [Horsky 2018](https://academic.oup.com/jamia/article/25/5/465/4601882) reported 41 versus 12 errors (11% versus 3%) over 748 comparisons by 17 physicians. The [full study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7647001/) compared different EHRs, so grouping alone cannot explain the difference. [Twinlist](https://pmc.ncbi.nlm.nih.gov/articles/PMC3900136) highlighted dose and frequency differences for similar drugs in a 20-person pilot.
- **Alerts.** [Van der Sijs 2006](https://pmc.ncbi.nlm.nih.gov/articles/PMC1447540) reported 49–96% overrides. [Paterno 2009](https://pmc.ncbi.nlm.nih.gov/articles/PMC2605599) compared sites with 10% and 29% compliance. [Phansalkar 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC2995688) recommends three levels using words, color, shape and position. Explain the hazard, instruction and consequence. Reserving red for allergies and high-risk conflicts was CareLoop's choice.
- **Provenance.** [Neuse et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13779612/) reported median abstraction time of 9.4 versus 3.6 minutes per patient and accuracy of 68% versus 89%. Four clinicians and 20 patients in research abstraction support showing citations, without predicting performance at the bedside.
