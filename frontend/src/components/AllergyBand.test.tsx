import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type FactValues, type ReviewFact } from '../api/client'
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

/** The pill's label as a screen reader reads it: the words, then the full stop that is
 * hidden on screen (a child element, so a plain text query would miss it). */
function label(words: string) {
  return screen.getByText((_, element) => element?.classList.contains('allergy-band__label') === true && element.textContent === words)
}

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

  it('shows an allergy nobody has reviewed, marked AI-suggested, with where it came from', () => {
    renderBand({ state: 'ready', allergies: [fact(1, { reaction: 'rash' })] }, '/patients/5/facts')

    expect(screen.getByRole('img', { name: 'AI-suggested' })).toBeInTheDocument()
    expect(screen.getByText(/AI-suggested from discharge_lakeview_0914\.pdf, 14 Sep 2026; not yet verified\./))
      .toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review allergies' })).toHaveAttribute('href', '/patients/5/facts')
  })

  it('leaves out the review link on the Facts tab itself', () => {
    renderBand({ state: 'ready', allergies: [fact(1, {})] })

    expect(screen.queryByRole('link', { name: 'Review allergies' })).not.toBeInTheDocument()
  })

  it('says allergies are not recorded, never "no known allergies", when none were read', () => {
    renderBand({ state: 'ready', allergies: [] })

    expect(label('Allergies not recorded.')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/no known/i)
  })

  it('says allergies may be incomplete while a document failed or is still being read', () => {
    renderBand({ state: 'ready', allergies: [] }, undefined, () => {}, { failed: 3, reading: 1 })

    expect(label('Allergies not recorded.')).toBeInTheDocument()
    expect(screen.getByText(
      'No document read so far lists any, but 3 documents could not be read and 1 is still being read, ' +
        'so this may be incomplete.',
    )).toBeInTheDocument()
  })

  it('names one unread document in the singular', () => {
    renderBand({ state: 'ready', allergies: [] }, undefined, () => {}, { failed: 0, reading: 1 })

    expect(screen.getByText(
      'No document read so far lists any, but 1 document is still being read, so this may be incomplete.',
    )).toBeInTheDocument()
  })

  it('says a known list may be incomplete too while a document failed', () => {
    renderBand(
      { state: 'ready', allergies: [fact(1, { reaction: 'rash' }, { status: 'approved', review: REVIEW })] },
      undefined, () => {}, { failed: 1, reading: 0 },
    )

    expect(screen.getByText('penicillin')).toBeInTheDocument()
    expect(screen.getByText('1 document could not be read, so this may be incomplete.')).toBeInTheDocument()
  })

  it('says allergies are unavailable when they could not load, and tries again', () => {
    const onRetry = vi.fn()
    renderBand({ state: 'unavailable' }, undefined, onRetry)

    expect(label('Allergies unavailable.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again to load allergies' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

describe('api.allergies', () => {
  it('keeps the allergy facts that were not rejected', async () => {
    const facts = [
      fact(1, { reaction: 'rash' }),
      fact(2, { name: 'latex' }, { status: 'rejected', review: REVIEW }),
      { ...fact(3, {}), current: { ...NONE, kind: 'medication' as const, name: 'metformin' } },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(facts), { status: 200 })))

    expect((await api.allergies(5)).map((item) => item.id)).toEqual([1])
  })
})
