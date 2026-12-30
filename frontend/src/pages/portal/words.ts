// The portal's words built from data, for its pages and their tests. Fixed text, never
// the model's (decision raggarwal24/015).
import type { Concern, PortalDocument, PortalDocumentState, PortalItem } from '../../api/client'
import { formatDate, patientDocType } from '../../format'

/** Keep date-only values on the same calendar day in both languages. */
export function portalDate(iso: string, spanish = false): string {
  if (!spanish) return formatDate(iso)
  const date = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso)
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function portalType(type: PortalDocument['doc_type'], spanish = false): string {
  if (!spanish) return patientDocType(type)
  return {
    prescription: 'Receta',
    discharge_summary: 'Resumen de alta',
    lab_report: 'Informe de laboratorio',
    unknown: 'Otro documento',
  }[type]
}

/** "1 item" or "3 items". */
export function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** An amount and its unit, as written: "500 mg", "7.2 %". */
export function amount(value: number | null, unit: string | null): string | null {
  return value === null ? null : [value, unit].filter(Boolean).join(' ')
}

/** The item's details in plain words, by kind. An Unverified fact has no amount here:
 * honor the flag even if an unexpected response includes the hidden value. */
export function itemDetails(item: PortalItem, spanish = false): string[] {
  const details: (string | null)[] = []
  switch (item.kind) {
    case 'medication':
      if (!item.amount_hidden) details.push(amount(item.dose, item.dose_unit_text))
      details.push(item.how_often, item.how_taken)
      if (item.active === false) details.push(spanish ? 'Suspendido' : 'Stopped')
      break
    case 'allergy':
      details.push(item.reaction)
      break
    case 'lab_result':
      if (!item.amount_hidden) details.push(amount(item.value, item.value_unit_text) ?? item.value_text)
      details.push(portalDate(item.date ?? item.document_date, spanish))
      break
    case 'diagnosis':
      details.push(item.date && portalDate(item.date, spanish))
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
export function documentTitle(document: PortalDocument, spanish = false): string {
  const added = document.dated_by === 'upload' ? (spanish ? 'agregado el ' : 'added on ') : ''
  return `${portalType(document.doc_type, spanish)}, ${added}${portalDate(document.document_date, spanish)}`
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
