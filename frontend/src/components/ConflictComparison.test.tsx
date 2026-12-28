import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conflict, ConflictRule, ConflictStatus, FactValues, ReviewFact } from '../api/client'
import { ConflictComparison } from './ConflictComparison'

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
  it('keeps a recorded statement verbatim and labels the clinician correction separately', () => {
    const corrected = fact(1, { kind: 'medication', name: 'amlodipine', dose: 5, dose_unit_text: 'mg' })
    corrected.extracted.quote = 'Take one 5 mg tablet at night.'
    corrected.current = { ...corrected.current, dose: 10 }
    corrected.correction = { values: corrected.current, note: 'Dose confirmed.' }
    corrected.status = 'corrected'
    const original = fact(2, { kind: 'medication', name: 'amlodipine', dose: 5, dose_unit_text: 'mg' })
    draw(conflict(1, 'C1', 'open', [corrected, original]))

    const [first, second] = within(screen.getByRole('group', { name: 'Sources' })).getAllByRole('button')
    expect(within(first).getByText(corrected.extracted.quote)).toBeInTheDocument()
    expect(within(first).getByText('Clinician correction: amlodipine 10 mg')).toBeInTheDocument()
    expect(within(second).getByText(original.extracted.quote)).toBeInTheDocument()
    expect(second).not.toHaveTextContent('Clinician correction')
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
