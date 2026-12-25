// What each conflict rule means for the screen: its severity tier, its label, what its
// alert says, and the order the Possible conflicts tab lists conflicts in. Kept apart from
// ConflictComparison.tsx so that file exports only components (fast refresh), and so
// the tiers live in one place (docs/ux-redesign.md, States; decision ymarwaha/020).
import { Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { Conflict, ConflictRule, ReviewFact } from '../api/client'

/** How much harm a rule can mean (docs/ux-redesign.md, States; decision `ymarwaha/020`):
 * C1 to C3 can harm a patient, so they are the only red; C5 is the model's guess, so it
 * asks for a look; C4 is a gap, not a disagreement. */
export type Tier = 'risk' | 'caution' | 'neutral'

export const CONFLICT_RULES: Record<ConflictRule, { tier: Tier; label: string }> = {
  C1: { tier: 'risk', label: 'High risk · Dose, frequency or route differs' },
  C2: { tier: 'risk', label: 'High risk · Allergy and medication' },
  C3: { tier: 'risk', label: 'High risk · Stopped drug listed as active' },
  C4: { tier: 'neutral', label: 'Missing info' },
  C5: { tier: 'caution', label: 'Check · Contradiction the AI found' },
}

/** The icon each tier's label draws. Missing info takes Info, not the neutral tone's
 * plain circle, because it still asks someone to find the detail. */
export const TIER_ICON: Record<Tier, LucideIcon> = { risk: OctagonAlert, caution: TriangleAlert, neutral: Info }

const TIER_ORDER: Record<Tier, number> = { risk: 0, caution: 1, neutral: 2 }

/** The order the tab lists conflicts in: open high risk first, then the other open ones
 * (a model's Check before a missing detail), then the decided ones. Within a group the
 * backend's order (newest first) is kept, since `sort` is stable. */
export function orderConflicts(conflicts: Conflict[]): Conflict[] {
  const rank = (conflict: Conflict) =>
    conflict.status === 'open' ? TIER_ORDER[CONFLICT_RULES[conflict.rule].tier] : 3
  return [...conflicts].sort((a, b) => rank(a) - rank(b))
}

/** What a conflict is about, as its heading: its facts' names, each once, such as
 * "penicillin and Amoxil" or "metformin". */
export function conflictSubject(conflict: Conflict): string {
  const names: string[] = []
  for (const fact of conflict.facts) {
    const name = fact.current.name
    if (!names.some((seen) => seen.toLowerCase() === name.toLowerCase())) names.push(name)
  }
  return names.join(' and ')
}

/** Where a fact was read: "discharge_lakeview.pdf, page 2". */
function where(fact: ReviewFact): string {
  return `${fact.document_filename}, page ${fact.extracted.page}`
}

/** What the alert above a conflict's sources says, in the order a safety alert is
 * read: the hazard (what disagrees, naming each source), the instruction (what to check
 * before acting) and the consequence (why it matters). Built from the facts, never from
 * the model's words, so it reads the same for every conflict of a rule; the reasons
 * list under it carries the specifics (record `ymarwaha/027`, Phansalkar 2010).
 *
 * The documents' own dates are not on `ReviewFact`, so the hazard names the file and
 * page only. */
export function conflictAlert(conflict: Conflict): { hazard: string; instruction: string; consequence: string } {
  const subject = conflictSubject(conflict)
  const [first, second] = conflict.facts
  const both = second ? `${where(first)} and ${where(second)}` : where(first)
  switch (conflict.rule) {
    case 'C1':
      return {
        hazard: `${both} give ${subject} with a different dose, frequency or route.`,
        instruction: 'Confirm the current order with the prescriber before the next dose.',
        consequence: 'A wrong dose, frequency or route can harm the patient.',
      }
    case 'C2': {
      const allergy = conflict.facts.find((fact) => fact.current.kind === 'allergy')
      const drug = conflict.facts.find((fact) => fact !== allergy)
      return {
        hazard: allergy && drug
          ? `${where(allergy)} lists an allergy to ${allergy.current.name}, and ${where(drug)} lists ${drug.current.name}, which the rules matched to it.`
          : `${both} list an allergy and a medication the rules matched: ${subject}.`,
        instruction: 'Confirm the allergy and its reaction with the patient before the medication is given.',
        consequence: 'A drug the patient is allergic to can cause a severe reaction.',
      }
    }
    case 'C3': {
      const stopped = conflict.facts.find((fact) => fact.current.active === false)
      const active = conflict.facts.find((fact) => fact.current.active === true)
      return {
        hazard: stopped && active
          ? `${where(stopped)} lists ${subject} as stopped, and ${where(active)} lists it as active.`
          : `${both} disagree on whether ${subject} is stopped.`,
        instruction: 'Confirm with the prescriber whether the patient should still take it.',
        consequence: 'A stopped drug given in error can harm the patient.',
      }
    }
    case 'C4':
      return {
        hazard: `${both} ${second ? 'leave' : 'leaves'} out a detail of ${subject} that is needed to compare it.`,
        instruction: 'Find the detail in the original document, or ask the team that wrote it.',
        consequence: `Until then, CareLoop cannot check ${subject} against other sources.`,
      }
    case 'C5':
      return {
        hazard: `The AI found that ${both} may disagree about ${subject}.`,
        instruction: 'Read both quotes and decide which one applies.',
        consequence: 'The AI can be wrong, so check the originals before acting on either.',
      }
  }
}
