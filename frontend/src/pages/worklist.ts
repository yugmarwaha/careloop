// What the worklist's filters count and hold, and which patients a search matches. Plain
// functions over the patients `GET /api/patients` returns, so every screen agrees on the
// rules (decisions `sbhargava24/035`, `ymarwaha/036`).
import type { Patient } from '../api/client'
import type { Lane, WorkKind } from '../preferences/messages'

/** The lane tiles, in the order of the workflow: everyone, then what waits on a person,
 * then documents still being read. */
export const LANES: readonly Lane[] = ['all', 'facts', 'conflicts', 'failed', 'reading']

/** Each lane's and each kind of work's count for one patient. */
const COUNT: Record<Exclude<Lane, 'all'> | WorkKind, (patient: Patient) => number> = {
  facts: (patient) => patient.waiting_count,
  conflicts: (patient) => patient.open_conflict_count,
  failed: (patient) => patient.failed_document_count,
  reading: (patient) => patient.reading_document_count,
  concerns: (patient) => patient.open_concern_count,
}

/** Whether `patient` belongs in `lane`: every patient is in All, and a patient is in
 * another lane while its count is above zero. */
export function inLane(patient: Patient, lane: Lane): boolean {
  return lane === 'all' || COUNT[lane](patient) > 0
}

/** One tile: the lane's total across the list, and how many patients carry it. For
 * All both are the number of patients. */
export interface LaneTotal {
  lane: Lane
  count: number
  patients: number
}

export function laneTotals(patients: readonly Patient[]): LaneTotal[] {
  return LANES.map((lane) =>
    lane === 'all'
      ? { lane, count: patients.length, patients: patients.length }
      : {
          lane,
          count: patients.reduce((sum, patient) => sum + COUNT[lane](patient), 0),
          patients: patients.filter((patient) => inLane(patient, lane)).length,
        },
  )
}

/** Text for matching: lower case, with accents taken off, so "jose" finds "José". */
function folded(words: string): string {
  return words.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Whether `query` is part of the patient's name or MRN, ignoring case, accents and the
 * spaces around it. A blank query matches everyone. */
export function matchesPatient(patient: Pick<Patient, 'full_name' | 'mrn'>, query: string): boolean {
  const wanted = folded(query.trim())
  return !wanted || folded(patient.full_name).includes(wanted) || folded(patient.mrn).includes(wanted)
}
