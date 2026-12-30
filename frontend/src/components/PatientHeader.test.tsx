import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Patient } from '../api/client'
import { TEST_PATIENT } from '../pages/workspace.testing'
import type { AllergyState } from './AllergyBand'
import { PatientHeader } from './PatientHeader'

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
  it('tells the allergy band which documents are not read yet', () => {
    renderHeader({ ...TEST_PATIENT, failed_document_count: 2, reading_document_count: 0 })

    expect(screen.getByText(/2 documents could not be read, so this may be incomplete\./)).toBeInTheDocument()
  })

  it('holds the room for the details and allergies while the patient loads', () => {
    render(
      <MemoryRouter>
        <PatientHeader patientId={5} patient={null} loading allergies={{ state: 'loading' }} onRetryAllergies={() => {}}
          documentTitle="Patient" />
      </MemoryRouter>,
    )

    expect(document.querySelector('.patient-header__identity--waiting')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('Checking the record…')).toBeInTheDocument()
  })
})
