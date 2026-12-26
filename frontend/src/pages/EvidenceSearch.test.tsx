import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SearchResult } from '../api/client'
import EvidenceSearch from './EvidenceSearch'

const POTASSIUM: SearchResult = {
  document_id: 7, filename: 'labs_1020.pdf', page: 1, text: 'Potassium 4.3 mmol/L (3.5 to 5.0)',
}

/** A fake search endpoint for patient 5. Every request is recorded in `calls`. */
function fakeSearch(answer: () => Response) {
  const calls: { url: string; method: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return answer()
  }))
  return calls
}

function search(query: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: /Search this patient/ }), { target: { value: query } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

describe('evidence search', () => {
  it('shows a passage as text, never as markup: it came from an uploaded file', async () => {
    fakeSearch(() => Response.json([{ ...POTASSIUM, text: '<b>Potassium</b> 4.3' }]))
    const { container } = render(<EvidenceSearch patientId={5} />)

    search('potassium')

    const results = await screen.findByRole('list', { name: 'Passages found' })
    expect(results.querySelector('.evidence-search__text')).toHaveTextContent('<b>Potassium</b> 4.3')
    expect(container.querySelector('b')).toBeNull()
    // The question's word is marked in the passage, as text.
    expect([...results.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['Potassium'])
  })
})
