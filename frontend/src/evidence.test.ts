import { describe, expect, it } from 'vitest'
import { findQuote, highlight } from './evidence'

const PAGE = 'Allergies: Penicillin (rash).\nDischarge medications:\n1. Metformin 500 mg by mouth\ntwice daily'

describe('findQuote', () => {
  it('finds a quote in any case, across line breaks and extra spaces', () => {
    expect(findQuote(PAGE, 'penicillin (RASH)')).toEqual([11, 28])
    const [start, end] = findQuote(PAGE, 'Metformin 500 mg by mouth  twice daily')!
    expect(PAGE.slice(start, end)).toBe('Metformin 500 mg by mouth\ntwice daily')
  })

  it('treats characters in the quote literally, not as a pattern', () => {
    expect(findQuote('dose 0.5 mg', '0.5 mg')).toEqual([5, 11])
    expect(findQuote('dose 015 mg', '0.5 mg')).toBeNull()
  })

  it('reports a quote that is not on the page, and an empty one', () => {
    expect(findQuote(PAGE, 'CKD stage 2')).toBeNull()
    expect(findQuote(PAGE, '   ')).toBeNull()
  })
})

describe('highlight', () => {
  it('marks every quote on the page and the selected one apart', () => {
    const segments = highlight('Allergy: penicillin. Takes metformin daily.', ['penicillin', 'metformin'], 'metformin')

    expect(segments).toEqual([
      { text: 'Allergy: ', mark: 'none' },
      { text: 'penicillin', mark: 'quote' },
      { text: '. Takes ', mark: 'none' },
      { text: 'metformin', mark: 'selected' },
      { text: ' daily.', mark: 'none' },
    ])
  })

  it('keeps the whole text, and lets the selected quote win an overlap', () => {
    const text = 'metformin 500 mg twice daily'
    const segments = highlight(text, ['metformin 500 mg', '500 mg twice daily'], '500 mg twice daily')

    expect(segments.map((s) => s.text).join('')).toBe(text)
    expect(segments).toEqual([
      { text: 'metformin ', mark: 'quote' },
      { text: '500 mg twice daily', mark: 'selected' },
    ])
  })

  it('leaves the page unmarked when no quote is on it', () => {
    expect(highlight('Potassium 4.3', ['CKD stage 2'], 'CKD stage 2')).toEqual([
      { text: 'Potassium 4.3', mark: 'none' },
    ])
    expect(highlight('', ['x'])).toEqual([])
  })
})
