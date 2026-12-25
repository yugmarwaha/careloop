import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SearchResult } from '../api/client'
import EvidenceSearch from './EvidenceSearch'

const POTASSIUM: SearchResult = {
  document_id: 7, filename: 'labs_1020.pdf', page: 1, text: 'Potassium 4.3 mmol/L (3.5 to 5.0)',
}
const DISCHARGE: SearchResult = {
  document_id: 1, filename: 'discharge_lakeview.pdf', page: 2, text: 'Repeat potassium in 2 weeks.',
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
  it("finds passages in this patient's documents, closest first, each with its page to open", async () => {
    const calls = fakeSearch(() => Response.json([POTASSIUM, DISCHARGE]))
    render(<EvidenceSearch patientId={5} />)

    search('  potassium level  ')

    const results = await screen.findByRole('list', { name: 'Passages found' })
    const items = within(results).getAllByRole('listitem')
    expect(items.map((item) => within(item).getByRole('heading').textContent)).toEqual([
      'labs_1020.pdf · page 1', 'discharge_lakeview.pdf · page 2',
    ])
    expect(items[0]).toHaveTextContent('Potassium 4.3 mmol/L (3.5 to 5.0)')
    expect(within(items[0]).getByRole('link', { name: 'Open labs_1020.pdf, page 1' }))
      .toHaveAttribute('href', '/api/documents/7/file#page=1')
    // In the body, trimmed, so the question stays out of URLs and access logs.
    expect(calls).toEqual([{ url: '/api/patients/5/search', method: 'POST', body: { query: 'potassium level' } }])    // The count is announced in the status region that was on the page from the start.
    expect(screen.getByRole('status')).toHaveTextContent('2 passages found for “potassium level”.')
  })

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

  it('says so when no passage comes back', async () => {
    fakeSearch(() => Response.json([]))
    render(<EvidenceSearch patientId={5} />)

    search('warfarin')

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No passages found for “warfarin”.'))
  })

  it("shows the server's plain-words reason when the search cannot run", async () => {
    fakeSearch(() => Response.json({ detail: 'Search is unavailable right now. Try again in a minute.' }, { status: 503 }))
    render(<EvidenceSearch patientId={5} />)

    search('potassium')

    expect(await screen.findByRole('alert')).toHaveTextContent('Search is unavailable right now.')
    expect(screen.queryByRole('list', { name: 'Passages found' })).toBeNull()
  })

  it('sends nothing until there is something to search for', () => {
    const calls = fakeSearch(() => Response.json([]))
    render(<EvidenceSearch patientId={5} />)

    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
    fireEvent.change(screen.getByRole('searchbox', { name: /Search this patient/ }), { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
    expect(calls).toEqual([])
  })
})

describe('evidence search as an inline panel', () => {
  it('takes focus into its field when opened with a close handler, and closes by button or Escape', () => {
    fakeSearch(() => Response.json([]))
    const onClose = vi.fn()
    render(<EvidenceSearch patientId={5} onClose={onClose} />)

    expect(screen.getByRole('searchbox', { name: /Search this patient/ })).toHaveFocus()
    // The hint is the placeholder; the note says it decides nothing, and describes the field.
    expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'For example: potassium, or stopped lisinopril')
    expect(screen.getByRole('searchbox')).toHaveAccessibleDescription('Finds passages in this patient’s documents. It decides nothing.')
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('stands alone without a close button or focus grab when it has no close handler', () => {
    fakeSearch(() => Response.json([]))
    render(<EvidenceSearch patientId={5} />)

    expect(screen.getByRole('searchbox')).not.toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Close search' })).not.toBeInTheDocument()
  })
})
