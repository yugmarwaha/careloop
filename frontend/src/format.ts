/// <reference lib="es2022.intl" />
// How every screen writes dates and document types, so "2 Oct 2026" and "Lab report"
// look the same everywhere.
import type { DocumentType, Patient } from './api/client'
import type { Messages } from './preferences/context'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/** "10 Sep 2026", as in the mock-ups. Built by hand: `toLocaleDateString` gives "Sept"
 * or "Sep" depending on the browser's locale data.
 *
 * A date with no time (`2026-10-02`, such as a document's date) is read as that
 * calendar day. `new Date` would read it as midnight UTC, which is the day before
 * anywhere west of London. A timestamp is shown in the viewer's own time zone. */
export function formatDate(iso: string): string {
  const dateOnly = DATE_ONLY.exec(iso)
  if (dateOnly) {
    const [, year, month, day] = dateOnly
    return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`
  }
  const date = new Date(iso)
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/** "18 Oct 2026, 4:10 PM", in the viewer's own time zone, for a moment such as when a
 * fact was reviewed or a summary written. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  const hours = date.getHours() % 12 || 12
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${formatDate(iso)}, ${hours}:${minutes} ${date.getHours() < 12 ? 'AM' : 'PM'}`
}

const DOCUMENT_TYPE_NAMES: Record<DocumentType, string> = {
  prescription: 'Prescription',
  lab_report: 'Lab report',
  discharge_summary: 'Discharge summary',
  unknown: 'Unknown',
}

/** "Lab report" for `lab_report`. */
/** "Priya Nair" and "Dr. Priya Nair" both become "P. Nair": the short form of a
 * person's name in a status, the Decided by columns and a line of history. A leading
 * title is dropped, since the initial must be the given name's; a one-word name stays
 * as it is. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length > 2 && TITLES.test(parts[0])) parts.shift()
  return parts.length < 2 ? fullName.trim() : `${parts[0][0]}. ${parts.slice(1).join(' ')}`
}

const TITLES = /^(dr|mr|mrs|ms|mx|prof)\.?$/i

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null

/** "PN" for "Priya Nair" and "Dr. Priya Nair": the letters on the user's avatar in the
 * top bar. The given name's and the family name's first letters, a leading title
 * dropped as in `shortName`; a one-word name gives one letter. Decorative: the avatar
 * always carries the full name for screen readers. */
export function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length > 1 && TITLES.test(parts[0])) parts.shift()
  if (parts.length > 1 && /^(jr|sr|ii|iii|iv|v)\.?$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length === 0) return ''
  const letters = parts.length === 1 ? [parts[0]] : [parts[0], parts[parts.length - 1]]
  return letters.map((part) => (graphemes?.segment(part).containing(0)?.segment ?? Array.from(part)[0]).toLocaleUpperCase()).join('')
}

export function documentTypeName(type: DocumentType): string {
  return DOCUMENT_TYPE_NAMES[type]
}

/** A document's type for the patient: as staff see it, except that a type CareLoop
 * could not tell is "Other document", not "Unknown", which reads as a mistake. */
export function patientDocType(type: DocumentType): string {
  return type === 'unknown' ? 'Other document' : DOCUMENT_TYPE_NAMES[type]
}

/** "58 y · Male" ("58 años · Hombre" in Spanish), under a patient's name in the patient
 * list (mock-up 2), where the MRN has its own column. Either part is left out when not
 * known, and both make "". The words come from `useText()`. */
export function ageAndSex(patient: Pick<Patient, 'age' | 'sex'>, text: Messages): string {
  const parts = []
  if (patient.age !== null) parts.push(text.age(patient.age))
  if (patient.sex !== null) parts.push(text.sex[patient.sex])
  return parts.join(' · ')
}

/** "SYN-00412 · 58 y · Male", the line under a patient's name in mock-up 3. The age and
 * sex are left out when not known. */
export function patientDetails(patient: Pick<Patient, 'mrn' | 'age' | 'sex'>, text: Messages): string {
  return [patient.mrn, ageAndSex(patient, text)].filter(Boolean).join(' · ')
}
