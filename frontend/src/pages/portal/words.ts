// The portal's words built from data, for its pages and their tests. Fixed text, never
// the model's (decision raggarwal24/015).
import type { Concern, PortalDocument, PortalDocumentState, PortalItem } from '../../api/client'
import { formatDate, patientDocType } from '../../format'

/** "1 item" or "3 items". */
export function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** An amount and its unit, as written: "500 mg", "7.2 %". */
export function amount(value: number | null, unit: string | null): string | null {
  return value === null ? null : [value, unit].filter(Boolean).join(' ')
}

/** The item's details in plain words, by kind. An Unverified fact has no amount here:
 * the backend leaves it out and the card points to the original document. */
export function itemDetails(item: PortalItem): string[] {
  const details: (string | null)[] = []
  switch (item.kind) {
    case 'medication':
      details.push(amount(item.dose, item.dose_unit_text), item.how_often, item.how_taken)
      if (item.active === false) details.push('Stopped')
      break
    case 'allergy':
      details.push(item.reaction)
      break
    case 'lab_result':
      details.push(amount(item.value, item.value_unit_text) ?? item.value_text)
      details.push(formatDate(item.date ?? item.document_date))
      break
    case 'diagnosis':
      details.push(item.date && formatDate(item.date))
      break
  }
  return details.filter((d): d is string => Boolean(d))
}

/** What a document's state means to the patient. */
export const DOCUMENT_STATES: Record<PortalDocumentState, string> = {
  being_read: 'Being read',
  ready: 'Ready',
  checking: 'Your clinic is checking this file',
}

/** "Lab report, 2 Oct 2026", or "Prescription, added on 4 Oct 2026" when the document
 * has no date of its own: what a document is called on the patient's pages. */
export function documentTitle(document: PortalDocument): string {
  const added = document.dated_by === 'upload' ? 'added on ' : ''
  return `${patientDocType(document.doc_type)}, ${added}${formatDate(document.document_date)}`
}

/** When each item's open concern was sent, by fact id, for the line that replaces its
 * **Something looks wrong** button. */
export function openConcernDates(concerns: Concern[]): Map<number, string> {
  const dates = new Map<number, string>()
  for (const concern of concerns) {
    if (concern.status === 'open' && concern.fact_id !== null) dates.set(concern.fact_id, concern.created_at)
  }
  return dates
}
