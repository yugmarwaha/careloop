import { describe, expect, it } from 'vitest'
import { ageAndSex, formatDate, formatDateTime, initials, patientDetails, patientDocType, shortName } from './format'
import { messagesFor } from './preferences/messages'

const en = messagesFor('en')
const es = messagesFor('es')

describe('formatDate', () => {
  it.each([
    ['2026-10-02', '2 Oct 2026'],
    ['2026-01-01', '1 Jan 2026'],
    ['2026-12-31', '31 Dec 2026'],
  ])('reads a date with no time, %s, as that calendar day in every time zone', (iso, shown) => {
    expect(formatDate(iso)).toBe(shown)
  })

  it('shows a timestamp in the viewer’s own time zone', () => {
    const local = new Date(2026, 8, 10, 15, 0) // 10 Sep 2026, 15:00 where the test runs
    expect(formatDate(local.toISOString())).toBe('10 Sep 2026')
  })
})

describe('formatDateTime', () => {
  it('writes the day and a 12-hour time in the viewer\'s time zone', () => {
    expect(formatDateTime(new Date(2026, 9, 18, 16, 10).toISOString())).toBe('18 Oct 2026, 4:10 PM')
    expect(formatDateTime(new Date(2026, 9, 2, 0, 5).toISOString())).toBe('2 Oct 2026, 12:05 AM')
    expect(formatDateTime(new Date(2026, 9, 2, 12, 0).toISOString())).toBe('2 Oct 2026, 12:00 PM')
  })
})

describe('patientDetails', () => {
  it('gives the MRN, the age and the sex', () => {
    expect(patientDetails({ mrn: 'SYN-00412', age: 58, sex: 'male' }, en)).toBe('SYN-00412 · 58 y · Male')
  })

  it('shows an age of 0', () => {
    expect(patientDetails({ mrn: 'SYN-00412', age: 0, sex: 'female' }, en)).toBe('SYN-00412 · 0 y · Female')
  })

  it('leaves out what is not known', () => {
    expect(patientDetails({ mrn: 'SYN-00412', age: null, sex: null }, en)).toBe('SYN-00412')
    expect(patientDetails({ mrn: 'SYN-00412', age: null, sex: 'other' }, en)).toBe('SYN-00412 · Other')
  })
})

describe('ageAndSex', () => {
  it('gives the age and the sex, without the MRN', () => {
    expect(ageAndSex({ age: 58, sex: 'male' }, en)).toBe('58 y · Male')
  })

  it('leaves out what is not known', () => {
    expect(ageAndSex({ age: 0, sex: null }, en)).toBe('0 y')
    expect(ageAndSex({ age: null, sex: 'female' }, en)).toBe('Female')
    expect(ageAndSex({ age: null, sex: null }, en)).toBe('')
  })

  it('speaks Spanish, with the year agreeing with the age', () => {
    expect(ageAndSex({ age: 58, sex: 'male' }, es)).toBe('58 años · Hombre')
    expect(ageAndSex({ age: 1, sex: 'female' }, es)).toBe('1 año · Mujer')
    expect(patientDetails({ mrn: 'SYN-00412', age: null, sex: 'other' }, es)).toBe('SYN-00412 · Otro')
  })
})

describe('shortName', () => {
  it.each([
    ['Priya Nair', 'P. Nair'],
    ['Dr. Priya Nair', 'P. Nair'],
    ['Dr Nair', 'D. Nair'],
    ['  Nkem   Okafor ', 'N. Okafor'],
    ['Admin', 'Admin'],
  ])('writes %j as %j', (full, short) => {
    expect(shortName(full)).toBe(short)
  })
})

describe('patientDocType', () => {
  it('names a document type for the patient, and an unknown one as another document', () => {
    expect(patientDocType('lab_report')).toBe('Lab report')
    expect(patientDocType('unknown')).toBe('Other document')
  })
})

describe('initials', () => {
  it.each([
    ['Priya Nair', 'PN'],
    ['Dr. Priya Nair', 'PN'],
    ['Maria José da Silva', 'MS'],
    ['  nkem   okafor ', 'NO'],
    ['Admin', 'A'],
    ['', ''],
  ])('writes %j as %j', (full, letters) => {
    expect(initials(full)).toBe(letters)
  })
})
