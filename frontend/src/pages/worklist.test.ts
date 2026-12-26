import { describe, expect, it } from 'vitest'
import type { Patient } from '../api/client'
import { startHere } from './worklist'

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

describe('startHere', () => {
  it('points a clinician at open conflicts first, a tie going to the name first in the alphabet', () => {
    expect(startHere([DANIEL, AISHA, FARIDA], 'clinician')).toEqual({
      patient: AISHA, kind: 'conflicts', count: 2, kinds: ['conflicts', 'facts', 'failed'],
    })
  })
})
