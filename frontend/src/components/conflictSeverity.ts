// What each conflict rule means for the screen: its severity tier, its words, the one
// sentence its alert says, and the order the Possible conflicts tab lists conflicts in.
// Kept apart from ConflictComparison.tsx so that file exports only components (fast
// refresh), and so the tiers live in one place (docs/ux-redesign.md, States; decision
// ymarwaha/020).
import { Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { Conflict, ConflictRule } from '../api/client'

/** How much harm a rule can mean (docs/ux-redesign.md, States; decision `ymarwaha/020`):
 * C1 to C3 can harm a patient, so they are the only red; C5 is the model's guess, so it
 * asks for a look; C4 is a gap, not a disagreement. */
export type Tier = 'risk' | 'caution' | 'neutral'

/** The badge's word for each tier, the same for every rule in it. */
export const TIER_LABEL: Record<Tier, string> = { risk: 'High risk', caution: 'Check', neutral: 'Missing info' }

/** Each rule's tier and what it found, in a few words for the row beside the subject. */
export const CONFLICT_RULES: Record<ConflictRule, { tier: Tier; what: string }> = {
  C1: { tier: 'risk', what: 'Dose, frequency or route differs' },
  C2: { tier: 'risk', what: 'Allergy and medication' },
  C3: { tier: 'risk', what: 'Stopped drug listed as active' },
  C4: { tier: 'neutral', what: 'Missing a detail to compare' },
  C5: { tier: 'caution', what: 'Contradiction the AI found' },
}

/** The icon each tier's badge draws. Missing info takes Info, not the neutral tone's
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

/** The alert above a conflict's sources: one sentence, the hazard and then what to check
 * before acting. Built from the facts, never from the model's words, so it reads the same
 * for every conflict of a rule; the reasons under it carry the specifics, and the source
 * columns name the files (record `ymarwaha/027`, Phansalkar 2010). */
export function conflictAlert(conflict: Conflict): string {
  const subject = conflictSubject(conflict)
  switch (conflict.rule) {
    case 'C1':
      return `The sources give ${subject} a different dose, frequency or route: confirm the current order with the prescriber before the next dose.`
    case 'C2': {
      const allergy = conflict.facts.find((fact) => fact.current.kind === 'allergy')
      const drug = conflict.facts.find((fact) => fact !== allergy)
      return allergy && drug
        ? `${sentenceCase(drug.current.name)} matches the listed allergy to ${allergy.current.name}: confirm the allergy with the patient before it is given.`
        : `A medication matches a listed allergy (${subject}): confirm the allergy with the patient before it is given.`
    }
    case 'C3':
      return `${sentenceCase(subject)} is stopped in one source and active in another: confirm with the prescriber before it is given.`
    case 'C4':
      return `A detail of ${subject} needed to compare it is missing: find it in the original before relying on it.`
    case 'C5':
      return `The AI found that the sources may disagree about ${subject}: read both quotes before acting, since the AI can be wrong.`
  }
}

/** A drug name at the start of a sentence: "metformin" becomes "Metformin". */
function sentenceCase(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1)
}
