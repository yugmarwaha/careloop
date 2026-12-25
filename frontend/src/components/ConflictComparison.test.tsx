import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conflict, ConflictRule, ConflictStatus, FactValues, ReviewFact } from '../api/client'
import { ConflictComparison } from './ConflictComparison'
import { conflictSubject, orderConflicts } from './conflictSeverity'

// How the card draws a conflict; ConflictsPage.test.tsx covers the actions, focus and
// announcements through the page.

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

function fact(id: number, values: Partial<FactValues> & Pick<FactValues, 'kind' | 'name'>): ReviewFact {
  const full = { ...NONE, ...values }
  return {
    id, patient_id: 5, document_id: id, document_filename: `doc_${id}.pdf`, status: 'pending', problems: [],
    needs_acknowledgement: false, extracted: { ...full, quote: `${values.name} quote`, page: 1, confidence: 0.9 },
    correction: null, current: full, normalized_name: null, drug_class: null, review: null,
  }
}

function conflict(id: number, rule: ConflictRule, status: ConflictStatus, facts: ReviewFact[]): Conflict {
  return {
    id, patient_id: 5, rule, status, reasons: [`reason ${id}`], facts, decision: null, history: [],
    created_at: '2026-10-20T09:00:00Z',
  }
}

function draw(shown: Conflict) {
  render(
    <ConflictComparison conflict={shown} canDecide refusal={null} headingRef={() => {}}
      onDecided={() => {}} onReopened={() => {}} onDecidedElsewhere={() => {}} />,
  )
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ page: 1, text: 'page text', source: 'pdf_text' })))
})

describe('ConflictComparison', () => {
  it('orders open high risk first, then Check, then missing info, then decided, keeping order within each', () => {
    const one = [fact(1, { kind: 'diagnosis', name: 'a' })]
    const list = [
      conflict(1, 'C4', 'open', one), conflict(2, 'C1', 'resolved', one), conflict(3, 'C5', 'open', one),
      conflict(4, 'C3', 'open', one), conflict(5, 'C2', 'open', one), conflict(6, 'C2', 'dismissed', one),
    ]
    expect(orderConflicts(list).map((c) => c.id)).toEqual([4, 5, 3, 1, 2, 6])
  })

  it('names a conflict by its facts, each name once', () => {
    const facts = [fact(1, { kind: 'medication', name: 'metformin' }), fact(2, { kind: 'medication', name: 'Metformin' })]
    expect(conflictSubject(conflict(1, 'C1', 'open', facts))).toBe('metformin')
  })

  it('marks only the rows both sources have and disagree on', () => {
    draw(conflict(1, 'C1', 'open', [
      fact(1, { kind: 'medication', name: 'amlodipine', dose: 5, dose_unit_text: 'mg', frequency: 'once daily', active: true }),
      fact(2, { kind: 'medication', name: 'amlodipine', dose: 5, dose_unit_text: 'MG', frequency: 'twice daily', active: true }),
    ]))
    const [first] = screen.getAllByRole('table')
    expect(within(first).getByRole('row', { name: /Frequency/ })).toHaveTextContent('once daily (differs from the other source)')
    expect(within(first).getByRole('row', { name: /Dose/ })).toHaveTextContent(/^Dose5 mg$/)
    expect(within(first).getByRole('row', { name: /Status/ })).toHaveTextContent(/^StatusActive$/)
  })

  it('compares nothing between an allergy and a medication, whose fields differ by kind', () => {
    draw(conflict(1, 'C2', 'open', [
      fact(1, { kind: 'allergy', name: 'penicillin', reaction: 'rash' }),
      fact(2, { kind: 'medication', name: 'amoxicillin', dose: 500, dose_unit_text: 'mg' }),
    ]))
    expect(screen.queryByText(/differs from the other source/)).not.toBeInTheDocument()
    expect(screen.getByText('High risk')).toHaveClass('status-label--risk')
    expect(screen.getByText('Allergy and medication')).toBeInTheDocument()
  })

  it('draws a dismissed conflict on one line, neutral, with Show and Reopen', () => {
    draw(conflict(1, 'C2', 'dismissed', [fact(1, { kind: 'allergy', name: 'penicillin' })]))
    expect(screen.getByText('Dismissed')).toHaveClass('status-label--neutral')
    expect(screen.getByRole('region', { name: 'penicillin' })).toHaveClass('conflict-row--neutral')
    // Decided, so the severity keeps its words but loses its colour.
    expect(screen.getByText('High risk')).not.toHaveClass('status-label--risk')
    expect(screen.getByRole('button', { name: 'Show details: penicillin' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Reopen: penicillin' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('opens an open conflict under its line with a one-sentence alert, and Hide closes it', () => {
    draw(conflict(1, 'C2', 'open', [
      fact(1, { kind: 'allergy', name: 'penicillin', reaction: 'rash' }),
      fact(2, { kind: 'medication', name: 'amoxicillin', dose: 500, dose_unit_text: 'mg' }),
    ]))
    expect(screen.getByText('Amoxicillin matches the listed allergy to penicillin: confirm the allergy with the patient before it is given.'))
      .toHaveClass('conflict-alert__text')
    expect(screen.getByText('doc_1.pdf · p.1')).toBeInTheDocument()
    expect(screen.getByText('reason 1')).toBeInTheDocument()

    const hide = screen.getByRole('button', { name: 'Hide details: penicillin and amoxicillin' })
    expect(hide).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(hide)
    expect(screen.getByRole('button', { name: 'Show details: penicillin and amoxicillin' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Note/ })).not.toBeInTheDocument()
  })

  it('says who decided and when in the line, and marks the model’s reasons as AI-suggested', () => {
    const decided = conflict(1, 'C5', 'resolved', [fact(1, { kind: 'diagnosis', name: 'asthma' })])
    decided.decision = { decided_by: 2, decider_name: 'Priya Nair', decided_at: '2026-10-18T12:00:00Z', note: 'Checked.' }
    draw(decided)
    expect(screen.getByText(/^P\. Nair · 18 Oct 2026$/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Show details: asthma' }))
    expect(screen.getByText(/AI-suggested, not checked/)).toBeInTheDocument()
  })
})
