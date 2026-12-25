// What the patient list's lane tiles count and filter, which patient its **Start here**
// strip names, and which patients a search matches. Plain functions over the patients
// `GET /api/patients` returns, so the screen, its tests and any later screen agree on the
// rules (decisions `sbhargava24/035`, `ymarwaha/036`).
import type { Patient, Role } from '../api/client'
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

/** The work each role can act on, most pressing first. Only a clinician verifies facts
 * and decides conflicts (`require_role` in `fact_review.py` and `conflict_review.py`),
 * so a nurse is pointed only at documents that failed to read, which they can retry or
 * upload again. A conflict comes before facts, since it can mean harm now; a failed
 * document last for a clinician, since a nurse usually fixes it. */
const ORDER: Record<Role, readonly WorkKind[]> = {
  clinician: ['conflicts', 'facts', 'failed'],
  nurse: ['failed'],
  admin: [],
  patient: [], // a patient never sees the patient list
}

/** The patient to open first and why: the kind of work, and that patient's count.
 * `kinds` is every kind of work this role can act on that the patient has, the lead
 * `kind` first, so the strip can show them all without telling a nurse about facts they
 * cannot decide. */
export interface StartHere {
  patient: Patient
  kind: WorkKind
  count: number
  kinds: WorkKind[]
}

/** The first kind of work in `role`'s order that anyone has, and the patient with the
 * most of it; a tie goes to the name first in the alphabet, so the strip does not jump
 * between equal patients as the list reloads. Null when nothing waits on this role. */
export function startHere(patients: readonly Patient[], role: Role): StartHere | null {
  for (const kind of ORDER[role]) {
    let best: Patient | null = null
    for (const patient of patients) {
      const count = COUNT[kind](patient)
      if (count === 0) continue
      const lead = best === null ? 0 : COUNT[kind](best)
      if (best === null || count > lead || (count === lead && patient.full_name.localeCompare(best.full_name) < 0)) {
        best = patient
      }
    }
    if (best) {
      const chosen = best
      return { patient: chosen, kind, count: COUNT[kind](chosen), kinds: ORDER[role].filter((k) => COUNT[k](chosen) > 0) }
    }
  }
  return null
}

/** Text for matching: lower case, with accents taken off, so "jose" finds "José". */
function folded(words: string): string {
  return words.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Whether `query` is part of the patient's name or MRN, ignoring case, accents and the
 * spaces around it. A blank query matches everyone. This is the rule of the rail's
 * patient search too (`RailPatients.tsx`, decision `ymarwaha/035`), which should call
 * this function instead of its own copy. */
export function matchesPatient(patient: Pick<Patient, 'full_name' | 'mrn'>, query: string): boolean {
  const wanted = folded(query.trim())
  return !wanted || folded(patient.full_name).includes(wanted) || folded(patient.mrn).includes(wanted)
}
