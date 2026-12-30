import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SearchResult } from '../api/client'
import { PreferencesProvider } from '../preferences/PreferencesProvider'
import EvidenceSearch from './EvidenceSearch'
import { TEST_PATIENT } from './workspace.testing'

const POTASSIUM: SearchResult = {
  document_id: 7, filename: 'labs_1020.pdf', page: 1, text: 'Potassium 4.3 mmol/L (3.5 to 5.0)',
}
const DOCUMENTS = [{ id: 7, patient_id: 5, document_date: '2026-10-02' }]

function fakeSearch(answer: () => Response | Promise<Response>, documents: typeof DOCUMENTS | Response = DOCUMENTS) {
  const requests: { url: string; method: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'GET' && url === '/api/patients/5/documents') {
      return documents instanceof Response ? documents : Response.json(documents)
    }
    if (method === 'GET' && url === '/api/patients/6/documents') return Response.json([])
    requests.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return answer()
  }))
  return requests
}

function openSearch() {
  const view = render(<EvidenceSearch patientId={TEST_PATIENT.id} patient={TEST_PATIENT} />)
  const trigger = screen.getByRole('button', { name: 'Search documents' })
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog', { name: 'Search documents' })
  return { ...view, trigger, dialog, field: within(dialog).getByRole('searchbox') }
}

function search(query: string) {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

describe('evidence search', () => {
  it('explains missing patient details until the chart heading arrives', async () => {
    fakeSearch(() => Response.json([]))
    const { rerender } = render(<EvidenceSearch patientId={5} patient={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAccessibleDescription('Patient name and MRN unavailable.')
    rerender(<EvidenceSearch patientId={5} patient={TEST_PATIENT} />)
    expect(dialog).toHaveAccessibleDescription(`${TEST_PATIENT.full_name} · ${TEST_PATIENT.mrn}`)
    expect(screen.getByRole('searchbox')).toHaveFocus()
    search('potassium')
    await screen.findByText(/No passages found/)
  })

  it('identifies the chart and submits a trimmed, bounded query only on request', async () => {
    const requests = fakeSearch(() => Response.json([]))
    const { dialog, field, trigger } = openSearch()
    expect(dialog).toBeInstanceOf(HTMLDialogElement)
    expect(dialog).toHaveTextContent(TEST_PATIENT.full_name)
    expect(dialog).toHaveTextContent(TEST_PATIENT.mrn)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(field).toHaveFocus()
    expect(field).toHaveValue('')
    expect(field).toHaveAccessibleDescription(/It decides nothing/)
    expect(field).toHaveAttribute('maxlength', '500')
    search('   ')
    expect(requests).toEqual([])
    search(' potassium  ')
    expect(requests).toEqual([{ method: 'POST', url: '/api/patients/5/search', body: { query: 'potassium' } }])
    await screen.findByText(/No passages found/i)
    expect(screen.queryByRole('list', { name: 'Passages found' })).not.toBeInTheDocument()
  })

  it('keeps full passages in server order, marks words as text and links to the dated source page', async () => {
    const text = 'Laboratory results from the outpatient visit. '.repeat(4) + '<b>Potassium</b> 4.3'
    const next = { ...POTASSIUM, page: 2, text: 'Follow-up results' }
    fakeSearch(() => Response.json([{ ...POTASSIUM, text }, next]))
    const { field } = openSearch()
    search('potassium')

    const results = await screen.findByRole('list', { name: 'Passages found' })
    const rows = within(results).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(text)
    expect(rows[1]).toHaveTextContent(next.text)
    expect(results.querySelector('b')).toBeNull()
    expect([...results.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['Potassium'])
    expect(rows[0]).toHaveTextContent('2 Oct 2026')
    const link = within(rows[0]).getByRole('link', { name: 'Open labs_1020.pdf, page 1' })
    expect(link).toHaveAttribute('href', '/api/documents/7/file#page=1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('status')).toHaveTextContent(/2 passages/i)
    fireEvent.change(field, { target: { value: '' } })
    expect(results).not.toBeInTheDocument()
  })

  it('discards a late response when the field is cleared during a search', async () => {
    let finish!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { finish = resolve })
    fakeSearch(() => pending)
    const { field } = openSearch()
    search('potassium')
    expect(screen.getByRole('status')).toHaveTextContent(/Searching/i)
    fireEvent.change(field, { target: { value: '' } })
    await act(async () => { finish(Response.json([POTASSIUM])) })
    expect(screen.queryByRole('list', { name: 'Passages found' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).not.toHaveTextContent(/Searching|potassium/i)
  })

  it('retries a failed search without making the user retype the query', async () => {
    const requests = fakeSearch(vi.fn(() => Response.json([POTASSIUM]))
      .mockReturnValueOnce(Response.json({ detail: 'Search unavailable.' }, { status: 503 })))
    const { field } = openSearch()
    search('potassium')
    expect(await screen.findByRole('alert')).toHaveTextContent('Search unavailable.')
    expect(field).toHaveValue('potassium')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('list', { name: 'Passages found' })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual(requests[0])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps source links usable without document dates when metadata is unavailable', async () => {
    fakeSearch(() => Response.json([POTASSIUM]), new Response(null, { status: 503 }))
    openSearch()
    search('potassium')
    const list = await screen.findByRole('list', { name: 'Passages found' })
    expect(within(list).getByRole('link')).toHaveAttribute('href', '/api/documents/7/file#page=1')
    expect(list.querySelector('time')).toBeNull()
  })

  it('explains an empty document list and still allows a search', async () => {
    fakeSearch(() => Response.json([]), [])
    openSearch()
    expect(await screen.findByText('No documents to search.')).toBeVisible()
    search('potassium')
    await screen.findByText(/No passages found/i)
  })

  it('dismisses on backdrop click, restores focus and forgets the last query', async () => {
    fakeSearch(() => Response.json([POTASSIUM]))
    const { dialog, trigger } = openSearch()
    search('potassium')
    await screen.findByRole('list', { name: 'Passages found' })
    fireEvent.click(dialog)
    expect(dialog).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.queryByRole('list', { name: 'Passages found' })).not.toBeInTheDocument()
  })

  it('discards the previous chart’s results when switching patients', async () => {
    fakeSearch(() => Response.json([POTASSIUM]))
    const { rerender, dialog } = openSearch()
    search('potassium')
    await screen.findByRole('list', { name: 'Passages found' })
    const next = { ...TEST_PATIENT, id: 6, full_name: 'Jo Chen', mrn: 'SYN-00413' }
    rerender(<EvidenceSearch patientId={next.id} patient={next} />)
    expect(dialog).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(next.mrn)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.queryByRole('list', { name: 'Passages found' })).not.toBeInTheDocument()
  })

  it('localizes the dialog and document day while leaving clinical text intact', async () => {
    localStorage.setItem('careloop.language', 'es')
    try {
      fakeSearch(() => Response.json([POTASSIUM]))
      render(<PreferencesProvider><EvidenceSearch patientId={5} patient={TEST_PATIENT} /></PreferencesProvider>)
      fireEvent.click(screen.getByRole('button', { name: 'Buscar documentos' }))
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Potassium' } })
      fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
      const list = await screen.findByRole('list', { name: 'Pasajes encontrados' })
      expect(list).toHaveTextContent('2 oct 2026')
      expect(list).toHaveTextContent(POTASSIUM.text)
    } finally {
      localStorage.removeItem('careloop.language')
    }
  })
})
