// How every screen writes a fact in words, so "metformin 500 mg twice daily" reads the
// same on the timeline, the review screen and anywhere else.
import type { FactKind, FactValues } from './api/client'

/** The kinds in the order a record lists them: what the patient has, what they react
 * to, what they take, what was measured. The backend's timeline uses the same order. */
export const KIND_ORDER: FactKind[] = ['diagnosis', 'allergy', 'medication', 'lab_result']

const KIND_NAMES: Record<FactKind, [singular: string, plural: string]> = {
  diagnosis: ['Diagnosis', 'Diagnoses'],
  allergy: ['Allergy', 'Allergies'],
  medication: ['Medication', 'Medications'],
  lab_result: ['Lab result', 'Lab results'],
}

/** "Allergy" for one fact of the kind, "Allergies" for more. */
export function kindName(kind: FactKind, count: number): string {
  return KIND_NAMES[kind][count === 1 ? 0 : 1]
}

/** A fact in words, from its values as written:
 *
 * - medication: "metformin 500 mg twice daily, oral", or "… (stopped)"
 * - allergy: "penicillin (rash)"
 * - diagnosis: "type 2 diabetes"
 * - lab result: "HbA1c 8.1 %", "potassium 4.3 (no unit)", or "COVID-19 test positive"
 *
 * A missing unit is said out loud, because a number without one cannot be compared
 * (conflict rule C4). */
export function factText(values: FactValues): string {
  const parts = [values.name]
  switch (values.kind) {
    case 'medication':
      if (values.dose !== null) parts.push(joined(values.dose, values.dose_unit_text))
      if (values.frequency) parts.push(values.frequency)
      return parts.join(' ') + (values.route ? `, ${values.route}` : '') + (values.active === false ? ' (stopped)' : '')
    case 'allergy':
      return values.reaction ? `${values.name} (${values.reaction})` : values.name
    case 'diagnosis':
      return values.name
    case 'lab_result':
      if (values.value !== null) {
        parts.push(values.value_unit_text ? joined(values.value, values.value_unit_text) : `${values.value} (no unit)`)
      } else if (values.value_text) {
        parts.push(values.value_text)
      }
      return parts.join(' ')
  }
}

function joined(amount: number, unit: string | null): string {
  return unit ? `${amount} ${unit}` : String(amount)
}

const DRUG_CLASS_NAMES: Record<string, string> = {
  ace_inhibitors: 'ACE inhibitors',
  nsaids: 'NSAIDs',
}

/** A drug class from normalization (`DrugClass` in backend/app/normalization.py) in
 * words: "penicillins", "ACE inhibitors"; `other` is no class to show, so null. */
export function drugClassName(drugClass: string | null): string | null {
  if (drugClass === null || drugClass === 'other') return null
  return DRUG_CLASS_NAMES[drugClass] ?? drugClass.replace(/_/g, ' ')
}
