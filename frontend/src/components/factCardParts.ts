// FactCard's rules, apart from the component so a screen or test can use them: the
// low-confidence cut-off, each status's tone and words, who decided a fact, and a value
// split for display.
import { CircleCheck, CircleDashed, Pencil, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import type { FactStatus, FactValues, ReviewFact } from '../api/client'
import { factText } from '../facts'
import { formatDate, formatDateTime, shortName } from '../format'
import type { Tone } from './StatusLabel'

/** Below this, a fact says its AI confidence is low. The model's confidence is its own
 * guess, not a measured probability, so it decides nothing: it is shown only when low,
 * as one more reason to look, and never gates a decision (decision `ymarwaha/024`). */
export const LOW_CONFIDENCE = 0.8

/** Each status's tone, icon and word (proposal section 5, Facts tab, "Statuses"): the
 * model's unconfirmed output is the AI tone, a failed check amber, a person's decision
 * green, a rejection neutral. The API's `approved` reads "Verified": the button stays
 * **Approve**, its result is a verified fact (proposal section 10, answer 1). Corrected
 * and Rejected name their own icon, since the tone's default would make them look like
 * Verified and an inert neutral. */
const LABELS: Record<FactStatus, { tone: Tone; icon: LucideIcon; words: string }> = {
  pending: { tone: 'ai', icon: CircleDashed, words: 'AI-suggested' },
  unverified: { tone: 'caution', icon: TriangleAlert, words: 'Unverified' },
  approved: { tone: 'human', icon: CircleCheck, words: 'Verified' },
  corrected: { tone: 'human', icon: Pencil, words: 'Corrected' },
  rejected: { tone: 'neutral', icon: X, words: 'Rejected' },
}

/** A fact's status: `words` ("Verified"), and `by`, which ends the sentence for a
 * decided fact (" by P. Nair"), so the status reads "Verified by P. Nair" in full in
 * the row's tip. */
export function factStatusLabel(fact: ReviewFact): { tone: Tone; icon: LucideIcon; words: string; by: string } {
  return { ...LABELS[fact.status], by: fact.review ? ` by ${shortName(fact.review.reviewer_name)}` : '' }
}

/** When a fact was decided, "28 Nov 2026", with the reviewer's short name, for the
 * row's tip; null while nobody has. */
export function decidedOn(fact: ReviewFact): { name: string; date: string } | null {
  if (!fact.review) return null
  return { name: shortName(fact.review.reviewer_name), date: formatDate(fact.review.reviewed_at) }
}

/** Who stands behind the value, for the open row's line after the file and page
 * (decision ymarwaha/034): "Verified by Priya Nair, 28 Nov 2026, 4:02 PM", or
 * "AI-suggested, not yet reviewed" (with "a check on it failed" when Unverified). */
export function provenance(fact: ReviewFact): string {
  if (!fact.review) {
    return fact.status === 'unverified'
      ? 'AI-suggested, a check on it failed, not yet reviewed'
      : 'AI-suggested, not yet reviewed'
  }
  return `${LABELS[fact.status].words} by ${fact.review.reviewer_name}, ${formatDateTime(fact.review.reviewed_at)}`
}

/** A fact's words split so the magnitude can be set apart: `lead`, then `amount` and
 * `unit`, then `tail`. Joined with spaces as `FactValue` renders them, they are exactly
 * `factText(values)`, so the fact's name matches every announcement. */
export function valueParts(values: FactValues): { lead: string; amount?: string; unit?: string; tail: string } {
  if (values.kind === 'medication' && values.dose !== null) {
    const tail =
      (values.frequency ? ` ${values.frequency}` : '') +
      (values.route ? `, ${values.route}` : '') +
      (values.active === false ? ' (stopped)' : '')
    return { lead: values.name, amount: String(values.dose), unit: values.dose_unit_text ?? undefined, tail }
  }
  if (values.kind === 'lab_result' && values.value !== null) {
    return values.value_unit_text
      ? { lead: values.name, amount: String(values.value), unit: values.value_unit_text, tail: '' }
      : { lead: values.name, amount: String(values.value), tail: ' (no unit)' }
  }
  return { lead: factText(values), tail: '' }
}
