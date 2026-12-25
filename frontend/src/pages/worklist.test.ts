import { describe, expect, it } from 'vitest'
import type { Patient } from '../api/client'
import { inLane, laneTotals, matchesPatient, startHere } from './worklist'

function patient(id: number, fullName: string, counts: Partial<Patient> = {}): Patient {
  return {
    id, mrn: `SYN-${id}`, full_name: fullName, date_of_birth: null, age: null, sex: null,
    waiting_count: 0, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
    open_concern_count: 0, summary_status: 'none', ...counts,
  }
}

const DANIEL = patient(1, 'Daniel Reyes', { waiting_count: 4, open_conflict_count: 2 })
const AISHA = patient(2, 'Aisha Mensah', { waiting_count: 21, open_conflict_count: 2, failed_document_count: 1, reading_document_count: 1 })
const FARIDA = patient(3, 'Farida Shaikh')

describe('inLane', () => {
  it('puts every patient in All and a patient in another lane while its count is above zero', () => {
    expect(inLane(FARIDA, 'all')).toBe(true)
    expect(inLane(DANIEL, 'conflicts')).toBe(true)
    expect(inLane(DANIEL, 'failed')).toBe(false)
    expect(inLane(AISHA, 'reading')).toBe(true)
    expect(inLane(FARIDA, 'facts')).toBe(false)
  })
})

describe('laneTotals', () => {
  it('gives each lane its total and how many patients carry it, in the tiles’ order', () => {
    expect(laneTotals([DANIEL, AISHA, FARIDA])).toEqual([
      { lane: 'all', count: 3, patients: 3 },
      { lane: 'facts', count: 25, patients: 2 },
      { lane: 'conflicts', count: 4, patients: 2 },
      { lane: 'failed', count: 1, patients: 1 },
      { lane: 'reading', count: 1, patients: 1 },
    ])
  })

  it('is all zeros for no patients', () => {
    expect(laneTotals([]).every((total) => total.count === 0 && total.patients === 0)).toBe(true)
  })
})

describe('startHere', () => {
  it('points a clinician at open conflicts first, a tie going to the name first in the alphabet', () => {
    expect(startHere([DANIEL, AISHA, FARIDA], 'clinician')).toEqual({
      patient: AISHA, kind: 'conflicts', count: 2, kinds: ['conflicts', 'facts', 'failed'],
    })
  })

  it('points a clinician at the patient with the most conflicts, whatever the name', () => {
    const more = patient(4, 'Zoe Adams', { open_conflict_count: 3 })
    expect(startHere([DANIEL, AISHA, more], 'clinician')?.patient).toBe(more)
  })

  it('moves a clinician on to facts, then failed documents, when nothing comes before them', () => {
    const facts = patient(5, 'Meera Joshi', { waiting_count: 15 })
    const failed = patient(6, 'Ravi Shah', { failed_document_count: 2 })
    expect(startHere([failed, facts], 'clinician')).toEqual({ patient: facts, kind: 'facts', count: 15, kinds: ['facts'] })
    expect(startHere([failed, FARIDA], 'clinician')).toEqual({ patient: failed, kind: 'failed', count: 2, kinds: ['failed'] })
  })

  it('points a nurse only at failed documents, which a nurse can retry', () => {
    expect(startHere([DANIEL, AISHA], 'nurse')).toEqual({
      patient: AISHA, kind: 'failed', count: 1, kinds: ['failed'],
    })
    expect(startHere([DANIEL], 'nurse')).toBeNull()
  })

  it('lists only the kinds this role acts on, so a nurse is not shown facts they cannot decide', () => {
    expect(startHere([AISHA], 'nurse')?.kinds).toEqual(['failed'])
    expect(startHere([AISHA], 'clinician')?.kinds).toEqual(['conflicts', 'facts', 'failed'])
  })

  it('names nobody when nothing waits, or for an admin, who sees no patients', () => {
    expect(startHere([FARIDA], 'clinician')).toBeNull()
    expect(startHere([DANIEL, AISHA], 'admin')).toBeNull()
  })
})

describe('matchesPatient', () => {
  const jose = patient(7, 'José Álvarez', { mrn: 'SYN-00412' })

  it('finds a patient by part of the name or the MRN, ignoring case and accents', () => {
    expect(matchesPatient(jose, 'jose')).toBe(true)
    expect(matchesPatient(jose, 'ALVAREZ')).toBe(true)
    expect(matchesPatient(jose, 'syn-004')).toBe(true)
    expect(matchesPatient(jose, '412')).toBe(true)
  })

  it('matches everyone for a blank query and no one for text that is in neither', () => {
    expect(matchesPatient(jose, '')).toBe(true)
    expect(matchesPatient(jose, '   ')).toBe(true)
    expect(matchesPatient(jose, 'daniel')).toBe(false)
  })
})
