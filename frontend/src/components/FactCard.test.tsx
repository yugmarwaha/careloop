import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FactValues, ReviewFact } from '../api/client'
import { factText } from '../facts'
import { FactCard } from './FactCard'
import { LOW_CONFIDENCE, valueParts } from './factCardParts'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

const METFORMIN: FactValues = { ...NONE, kind: 'medication', name: 'metformin', dose: 500, dose_unit_text: 'mg', frequency: 'BID' }

function fact(extra: Partial<ReviewFact> = {}): ReviewFact {
  return {
    id: 1, patient_id: 5, document_id: 1, document_filename: 'discharge_lakeview_0914.pdf',
    status: 'pending', problems: [], needs_acknowledgement: false,
    extracted: { ...METFORMIN, quote: 'Metformin 500 mg BID', page: 2, confidence: 0.97 },
    correction: null, current: METFORMIN, normalized_name: null, drug_class: null, review: null,
    ...extra,
  }
}

const REVIEW = { reviewed_by: 2, reviewer_name: 'Priya Nair', reviewed_at: '2026-11-28T16:02:00Z', note: null }

describe('FactCard', () => {
  it('shows the kind, the value with its magnitude set apart, and the quote with its source', () => {
    render(<FactCard fact={fact()} selected onSelect={() => {}} />)

    const card = screen.getByRole('article', { name: 'metformin 500 mg BID' })
    expect(card).toHaveTextContent('Medication')
    expect(within(card).getByText('500')).toHaveClass('num')
    expect(within(card).getByText('mg')).toHaveClass('fact-card__unit')
    expect(card).toHaveTextContent('discharge_lakeview_0914.pdf · page 2 · AI-suggested, not yet reviewed')
    expect(within(card).getByText('Metformin 500 mg BID').tagName).toBe('BLOCKQUOTE')
  })

  it.each([
    ['pending', 'AI-suggested', 'AI-suggested', 'lucide-circle-dashed', 'fact-card--ai'],
    ['unverified', 'Unverified', 'Unverified', 'lucide-triangle-alert', 'fact-card--ai'],
    ['approved', 'Verified', 'Verified by P. Nair', 'lucide-circle-check', 'fact-card--human'],
    ['corrected', 'Corrected', 'Corrected by P. Nair', 'lucide-pencil', 'fact-card--human'],
    ['rejected', 'Rejected', 'Rejected by P. Nair', 'lucide-x', 'fact-card--neutral'],
  ] as const)('labels a %s fact in words, with an icon', (status, word, words, icon, edge) => {
    const decided = status !== 'pending' && status !== 'unverified'
    render(<FactCard fact={fact({ status, review: decided ? REVIEW : null })} selected={false} onSelect={() => {}} />)

    const card = screen.getByRole('article')
    expect(card).toHaveClass(edge)
    // The row shows the status as an icon; its tip names it in words, with who decided
    // and when, and is read with the row (decision ymarwaha/034).
    const label = card.querySelector('.fact-card__status')!
    // startsWith, not a RegExp built from `word`: SAST flags a non-literal pattern.
    expect(label.querySelector('.fact-card__status-words')?.textContent?.startsWith(word)).toBe(true)
    expect(label).toHaveTextContent(words)
    expect(label.querySelector('svg[aria-hidden="true"]')).toHaveClass(icon)
    if (decided) expect(card).toHaveTextContent(/P\. Nair · \d+ Nov 2026/)
  })

  it('opens its quote, reasons and form only while selected', () => {
    const { rerender } = render(
      <FactCard fact={fact({ status: 'unverified', problems: ['The unit mg is not in the quote.'] })} selected={false} onSelect={() => {}}>
        <p>the form</p>
      </FactCard>,
    )
    const card = screen.getByRole('article', { name: 'metformin 500 mg BID' })
    expect(card).toHaveTextContent('Source: discharge_lakeview_0914.pdf, page 2')
    expect(within(card).queryByText('Metformin 500 mg BID')).not.toBeInTheDocument()
    expect(screen.queryByText('the form')).not.toBeInTheDocument()

    rerender(
      <FactCard fact={fact({ status: 'unverified', problems: ['The unit mg is not in the quote.'] })} selected onSelect={() => {}}>
        <p>the form</p>
      </FactCard>,
    )
    expect(screen.getByText('the form')).toBeInTheDocument()
    expect(card).toHaveTextContent('discharge_lakeview_0914.pdf · page 2 · AI-suggested, a check on it failed, not yet reviewed')
  })

  it('strikes through the AI value of a corrected fact', () => {
    const corrected = { ...METFORMIN, dose: 850 }
    render(<FactCard fact={fact({ status: 'corrected', current: corrected, review: REVIEW })} selected onSelect={() => {}} />)

    expect(screen.getByRole('article', { name: 'metformin 850 mg BID' })).toHaveTextContent('The AI read: metformin 500 mg BID')
    expect(screen.getByText('metformin 500 mg BID').tagName).toBe('S')
  })

  it('lists why a fact is Unverified', () => {
    render(<FactCard fact={fact({ status: 'unverified', problems: ['The unit mg is not in the quote.'] })} selected onSelect={() => {}} />)

    expect(screen.getByRole('list', { name: 'Why it is Unverified' })).toHaveTextContent('The unit mg is not in the quote.')
  })

  it(`shows the confidence only below ${LOW_CONFIDENCE}`, () => {
    const low = fact()
    low.extracted = { ...low.extracted, confidence: 0.55 }
    const { rerender } = render(<FactCard fact={fact()} selected onSelect={() => {}} />)
    expect(screen.queryByText(/confidence/)).not.toBeInTheDocument()

    rerender(<FactCard fact={low} selected onSelect={() => {}} />)
    expect(screen.getByText(/Low AI confidence/)).toHaveTextContent('Low AI confidence (0.55)')
  })

  it('selects by its value button, which says whether it is pressed, and takes focus on request', () => {
    const onSelect = vi.fn()
    const { rerender } = render(<FactCard fact={fact()} selected={false} onSelect={onSelect} />)
    const button = screen.getByRole('button', { name: 'metformin 500 mg BID' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(onSelect).toHaveBeenCalled()

    rerender(<FactCard fact={fact()} selected onSelect={onSelect} focusRequest={1} />)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('article')).toHaveClass('is-selected')
    expect(button).toHaveFocus()
  })

  it('shows its history when given, else the review note, as text', () => {
    const noted = fact({ status: 'rejected', review: { ...REVIEW, note: 'not <b>here</b>' } })
    const { rerender } = render(<FactCard fact={noted} selected onSelect={() => {}} />)
    expect(screen.getByText('Note: “not <b>here</b>”')).toBeInTheDocument()

    rerender(
      <FactCard
        fact={noted}
        selected
        onSelect={() => {}}
        history={[{ id: 1, created_at: REVIEW.reviewed_at, actor_id: 2, actor_name: 'Priya Nair',
          action: 'fact.rejected', target_type: 'fact', target_id: 1, details: { note: 'not <b>here</b>' } }]}
      />,
    )
    expect(screen.getByRole('list', { name: 'History' })).toHaveTextContent('Rejected by P. Nair')
    expect(screen.queryByText(/^Note:/)).not.toBeInTheDocument()
    expect(document.querySelector('b')).toBeNull()
  })

  it.each<FactValues>([
    METFORMIN,
    { ...METFORMIN, route: 'oral', active: false },
    { ...METFORMIN, dose: null },
    { ...NONE, kind: 'lab_result', name: 'potassium', value: 4.3, value_unit_text: 'mmol/L' },
    { ...NONE, kind: 'lab_result', name: 'potassium', value: 4.3 },
    { ...NONE, kind: 'lab_result', name: 'COVID-19 test', value_text: 'positive' },
    { ...NONE, kind: 'allergy', name: 'penicillin', reaction: 'rash' },
    { ...NONE, kind: 'diagnosis', name: 'type 2 diabetes' },
  ])('splits $name into parts that read as factText', (values) => {
    const { lead, amount, unit, tail } = valueParts(values)
    const joined = lead + (amount !== undefined ? ` ${amount}` + (unit ? ` ${unit}` : '') : '') + tail
    expect(joined).toBe(factText(values))
  })
})
