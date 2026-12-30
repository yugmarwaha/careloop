import { cleanup, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FactValues, ReviewFact } from '../api/client'
import { factText } from '../facts'
import { FactCard, FactInspector } from './FactCard'
import { valueParts } from './factCardParts'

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

const HISTORY = {
  id: 1, created_at: REVIEW.reviewed_at, actor_id: 2, actor_name: REVIEW.reviewer_name,
  action: 'fact.approved', target_type: 'fact', target_id: 1, details: null,
}

describe('FactCard', () => {
  it("labels each fact status in words, with an icon", () => {
    for (const [status, word, words, icon, edge] of [
      ['pending', 'AI-suggested', 'AI-suggested', 'lucide-circle-dashed', 'fact-card--ai'],
      ['unverified', 'Unverified', 'Unverified', 'lucide-triangle-alert', 'fact-card--ai'],
      ['approved', 'Verified', 'Verified by P. Nair', 'lucide-circle-check', 'fact-card--human'],
      ['corrected', 'Corrected', 'Corrected by P. Nair', 'lucide-pencil', 'fact-card--human'],
      ['rejected', 'Rejected', 'Rejected by P. Nair', 'lucide-x', 'fact-card--neutral'],
    ] as const) {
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
      cleanup()
    }
  })

  it("splits each value into parts that read as factText", () => {
    for (const values of [
      METFORMIN,
      { ...METFORMIN, route: 'oral', active: false },
      { ...METFORMIN, dose: null },
      { ...NONE, kind: 'lab_result', name: 'potassium', value: 4.3, value_unit_text: 'mmol/L' },
      { ...NONE, kind: 'lab_result', name: 'potassium', value: 4.3 },
      { ...NONE, kind: 'lab_result', name: 'COVID-19 test', value_text: 'positive' },
      { ...NONE, kind: 'allergy', name: 'penicillin', reaction: 'rash' },
      { ...NONE, kind: 'diagnosis', name: 'type 2 diabetes' },
    ] as const) {
      const { lead, amount, unit, tail } = valueParts(values)
      const joined = lead + (amount !== undefined ? ` ${amount}` + (unit ? ` ${unit}` : '') : '') + tail
      expect(joined).toBe(factText(values))
    }
  })

  it('names the file on a row only when the list mixes documents', () => {
    const { rerender } = render(<FactCard fact={fact()} selected={false} onSelect={() => {}} />)
    expect(screen.getByText('discharge_lakeview_0914.pdf · p.2')).toBeInTheDocument()
    rerender(<FactCard fact={fact()} selected={false} showFile={false} onSelect={() => {}} />)
    expect(screen.getByText('Page 2')).toBeInTheDocument()
    expect(screen.queryByText('discharge_lakeview_0914.pdf · p.2')).not.toBeInTheDocument()
  })

  it('says who decided a fact once: in its history, or in a line of its own without one', () => {
    const decided = fact({ status: 'approved', review: REVIEW })
    const { rerender, container } = render(<FactInspector fact={decided} />)
    expect(container.querySelector('.fact-card__standing')).toHaveTextContent('Verified by Priya Nair')
    rerender(<FactInspector fact={decided} history={[HISTORY]} />)
    expect(container.querySelector('.fact-card__standing')).toBeNull()
  })
})
