import { describe, expect, it } from 'vitest'
import { highlight } from './evidence'

describe('highlight', () => {
  it('keeps the whole text, and lets the selected quote win an overlap', () => {
    const text = 'metformin 500 mg twice daily'
    const segments = highlight(text, ['metformin 500 mg', '500 mg twice daily'], '500 mg twice daily')

    expect(segments.map((s) => s.text).join('')).toBe(text)
    expect(segments).toEqual([
      { text: 'metformin ', mark: 'quote' },
      { text: '500 mg twice daily', mark: 'selected' },
    ])
  })
})
