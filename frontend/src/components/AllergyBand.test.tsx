import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type FactValues, type ReviewFact } from '../api/client'
import { AllergyBand, type AllergyState } from './AllergyBand'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

function fact(id: number, values: Partial<FactValues>, extra: Partial<ReviewFact> = {}): ReviewFact {
  const current: FactValues = { ...NONE, kind: 'allergy', name: 'penicillin', ...values }
  return {
    id, patient_id: 5, document_id: 1, document_filename: 'discharge_lakeview_0914.pdf',
    status: 'pending', problems: [], needs_acknowledgement: false,
    extracted: { ...current, fact_date: '2026-09-14', quote: 'Allergy: penicillin', page: 1, confidence: 0.95 },
    correction: null, current, normalized_name: null, drug_class: null, review: null,
    ...extra,
  }
}

const REVIEW = { reviewed_by: 2, reviewer_name: 'Priya Nair', reviewed_at: '2026-11-28T16:02:00Z', note: null }

function renderBand(
  allergies: AllergyState, reviewHref?: string, onRetry = () => {}, unread = { failed: 0, reading: 0 },
) {
  render(
    <MemoryRouter>
      <AllergyBand allergies={allergies} reviewHref={reviewHref} onRetry={onRetry} unreadDocuments={unread} />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('AllergyBand', () => {
  it('lists each allergy with its reaction, or says the reaction is not stated', () => {
    renderBand({
      state: 'ready',
      allergies: [
        fact(1, { reaction: 'rash' }, { status: 'approved', review: REVIEW }),
        fact(2, { name: 'latex' }, { status: 'approved', review: REVIEW }),
      ],
    })

    expect(screen.getByText('penicillin')).toBeInTheDocument()
    expect(screen.getByText('(rash)')).toBeInTheDocument()
    expect(screen.getByText('(reaction not stated)')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'AI-suggested' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('compares separate allergy sources and keeps each review status visible', () => {
    renderBand({ state: 'ready', allergies: [
      fact(1, { reaction: 'rash' }, { status: 'approved', review: REVIEW }),
      fact(2, { reaction: 'hives' }, { document_id: 2, document_filename: 'history.pdf' }),
    ] })
    screen.getByText('Compare sources').click()
    expect(screen.getByText('penicillin · pending')).toBeVisible()
    expect(screen.getByText('penicillin · approved')).toBeVisible()
    expect(screen.getByRole('link', { name: /history.pdf/ })).toHaveAttribute('href', expect.stringContaining('/2/file#page=1'))
  })

  it('shows an allergy nobody has reviewed, marked AI-suggested, with where it came from', () => {
    renderBand({ state: 'ready', allergies: [fact(1, { reaction: 'rash' })] }, '/patients/5/facts')

    expect(screen.getByRole('img', { name: 'AI-suggested' })).toBeInTheDocument()
    expect(screen.getByText(/AI-suggested from discharge_lakeview_0914\.pdf, 14 Sep 2026; not yet verified\./))
      .toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review allergies' })).toHaveAttribute('href', '/patients/5/facts')
  })

  it('holds the link’s place on the Facts tab without offering it, so the band keeps its height', () => {
    render(
      <MemoryRouter>
        <AllergyBand allergies={{ state: 'ready', allergies: [fact(1, {})] }} reviewHref="/patients/5/facts" reviewing onRetry={() => {}} />
      </MemoryRouter>,
    )

    expect(screen.queryByRole('link', { name: 'Review allergies' })).not.toBeInTheDocument()
    expect(screen.getByText('Review allergies')).toHaveClass('allergy-band__action--held')
  })
})
