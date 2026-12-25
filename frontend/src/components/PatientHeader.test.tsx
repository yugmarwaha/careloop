import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Patient } from '../api/client'
import { TEST_PATIENT } from '../pages/workspace.testing'
import type { AllergyState } from './AllergyBand'
import { PatientHeader } from './PatientHeader'
import { messagesFor } from '../preferences/messages'
import { workCounts } from './patientWork'

function renderHeader(
  patient: Patient | null,
  openTab?: string,
  allergies: AllergyState = { state: 'ready', allergies: [] },
) {
  render(
    <MemoryRouter>
      <PatientHeader patientId={5} patient={patient} allergies={allergies} onRetryAllergies={() => {}}
        openTab={openTab} documentTitle="Facts – Daniel Reyes" />
    </MemoryRouter>,
  )
}

describe('PatientHeader', () => {
  it('says "Patient" with no details or work while the patient loads', () => {
    renderHeader(null)

    expect(screen.getByRole('heading', { level: 1, name: 'Patient' })).toBeInTheDocument()
    expect(screen.queryByRole('term')).not.toBeInTheDocument()
    expect(screen.queryByText(/Allergies/)).not.toBeInTheDocument()
    expect(document.title).toBe('Facts – Daniel Reyes – CareLoop')
  })

  it('labels each identity field and ends with the MRN', () => {
    renderHeader(TEST_PATIENT)

    expect(screen.getByText(/SYN-00412/).closest('.patient-header__identity')).toHaveTextContent(
      /^Born 2 Mar 1968 \(58 y\) Sex Male MRN SYN-00412$/,
    )
  })

  // The identity line's words changed in the redesign (record sbhargava24/023): labelled
  // fields in NIST order, with no mid-dots, instead of "MRN · age · sex · born".
  it('leaves out a birth date that is not known', () => {
    renderHeader({ ...TEST_PATIENT, date_of_birth: null, age: null })

    expect(screen.getByText(/SYN-00412/).closest('.patient-header__identity')).toHaveTextContent(
      /^Sex Male MRN SYN-00412$/,
    )
  })

  it('shows the allergy band under the name once the patient is loaded', () => {
    renderHeader(TEST_PATIENT)

    expect(screen.getByText((_, element) => element?.classList.contains('allergy-band__label') === true && element.textContent === 'Allergies not recorded.')).toBeInTheDocument()
  })

  it('tells the allergy band which documents are not read yet', () => {
    renderHeader({ ...TEST_PATIENT, failed_document_count: 2, reading_document_count: 0 })

    expect(screen.getByText(/2 documents could not be read, so this may be incomplete\./)).toBeInTheDocument()
  })

  it('names one failed document in the singular, in a status region from the start', () => {
    renderHeader({ ...TEST_PATIENT, failed_document_count: 1 })

    expect(screen.getByRole('status')).toHaveTextContent(
      '1 document could not be read. The reasons and Retry are on the Documents tab.',
    )
  })

  it('keeps an empty status region when nothing failed, so a later failure is announced', () => {
    renderHeader(TEST_PATIENT)

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('workCounts', () => {
  it('gives a zero as a quiet "0" with no tone', () => {
    expect(workCounts(TEST_PATIENT, messagesFor('en')).map((item) => [item.words, item.tone])).toEqual([
      ['0', null], ['0', null], ['0', null], ['0', null],
    ])
  })
})
