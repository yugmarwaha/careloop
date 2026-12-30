import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Role, Summary, SummaryAttempt, SummaryView } from '../api/client'
import { routes } from '../routes'
import { answerWorkspace } from './workspace.testing'
import { POLL_MS } from './SummaryPage'

const DISCHARGE = { document_id: 1, document_filename: 'discharge_lakeview.pdf' }
const RX = { document_id: 3, document_filename: 'rx_northside.pdf' }

function summary(extra: Partial<Summary> = {}): Summary {
  return {
    id: 4,
    requested_by_name: 'Priya Nair',
    created_at: '2026-10-18T16:09:00Z',
    finished_at: '2026-10-18T16:10:00Z',
    out_of_date: false,
    out_of_date_reasons: [],
    sentences: [
      { text: 'Daniel Reyes has type 2 diabetes and hypertension.',
        citations: [{ fact_id: 3, page: 2, ...DISCHARGE }, { fact_id: 4, page: 2, ...DISCHARGE }] },
      { text: 'He takes metformin ER 1000 mg once daily and atorvastatin 40 mg at night.',
        citations: [{ fact_id: 9, page: 1, ...RX }, { fact_id: 6, page: 2, ...DISCHARGE }] },
    ],
    dropped_count: 1,
    ...extra,
  }
}

function attempt(status: SummaryAttempt['status'], failure_reason: string | null = null): SummaryAttempt {
  return { id: 5, status, failure_reason, requested_by_name: 'Priya Nair', created_at: '2026-10-20T09:00:00Z' }
}

/** A fake summary backend for patient 5. `views` are answered to GET in turn (the last
 * repeats), as the worker would move an attempt along; `generate` answers the POST. */
function fakeServer(options: { facts?: object[]; role?: Role; views: (SummaryView | Response)[]; generate?: SummaryView | Response }) {
  const calls: string[] = []
  let next = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: options.role ?? 'clinician' })
    }
    if (url === '/api/patients/5/facts') return Response.json(options.facts ?? [])
    if (url === '/api/patients/5/summary') {
      const view = options.views[Math.min(next++, options.views.length - 1)]
      return view instanceof Response ? view : Response.json(view)
    }
    if (url === '/api/patients/5/summaries' && method === 'POST' && options.generate) {
      return options.generate instanceof Response ? options.generate : Response.json(options.generate, { status: 202 })
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  return calls
}

/** What a printed page shows of `element`: the print stylesheets (SummaryPage.css,
 * CitationChip.css) hide the chips' buttons and popovers, and show
 * each chip's "[1]". jsdom applies no print media, so this drops the same parts. */
function printedText(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.citation-chip__button, .citation-chip__popover').forEach((part) => part.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ')
}

function openSummary() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/summary'] })} />)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the Summary tab', () => {
  it('groups only complete verified citations and excludes mismatched and pending passages', async () => {
    const facts = [3, 4, 6, 9].map(id => ({
      id, document_id: id === 9 ? 3 : 1, status: id === 6 ? 'pending' : id === 4 ? 'corrected' : 'approved',
      extracted: { quote: 'Evidence ' + id, page: 2 },
      current: { kind: 'diagnosis', name: 'Diagnosis ' + id, fact_date: '2026-09-15' },
    }))
    fakeServer({ facts, views: [{ current: summary(), attempt: null }] })
    openSummary()
    expect(await screen.findByRole('heading', { name: 'Diagnoses' })).toBeInTheDocument()
    expect(screen.getByText('15 Sep 2026')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clinical summary' })).toBeInTheDocument()
    expect(screen.getByText(/Evidence 4/)).toBeInTheDocument()
    expect(screen.queryByText(/Evidence (6|9)/)).not.toBeInTheDocument()
  })

  it('shows a sentence the model wrote as plain text, never as markup', async () => {
    // The model wrote the sentence from facts read out of uploaded files (RT8CP2).
    const sentence = { text: 'He takes <b>metformin</b><script>alert(1)</script>.',
      citations: [{ fact_id: 9, page: 1, ...RX }] }
    fakeServer({ views: [{ current: summary({ sentences: [sentence] }), attempt: null }] })
    openSummary()

    const card = await screen.findByRole('region', { name: 'Patient record summary' })
    expect(printedText(card)).toContain('He takes <b>metformin</b><script>alert(1)</script>.[1]')
    expect(card.querySelector('b, script')).toBeNull()
  })

  it('asks for a summary, says it is being written, and shows it when the worker is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const calls = fakeServer({
      views: [{ current: null, attempt: null }, { current: summary(), attempt: null }],
      generate: { current: null, attempt: attempt('generating') },
    })
    openSummary()

    expect(await screen.findByText('No summary yet')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Generate summary' }))

    const writing = await screen.findByText(/Writing a new summary/)
    expect(calls).toContain('POST /api/patients/5/summaries')
    // The button pressed is gone, so keyboard focus waits on the notice, not the page top.
    await waitFor(() => expect(writing.closest('.summary-page__writing')).toHaveFocus())
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await screen.findByRole('region', { name: 'Patient record summary' })).toBeInTheDocument()
    expect(screen.queryByText(/Writing a new summary/)).not.toBeInTheDocument()
    // Screen readers hear that it is ready, and focus lands on the new summary.
    expect(screen.getByText('The new summary is ready: 2 sentences.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Patient record summary' })).toHaveFocus())

    const loads = () => calls.filter((call) => call === 'GET /api/patients/5/summary').length
    const settled = loads()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(loads()).toBe(settled)
  })

  it('says why a summary is out of date and offers a new one', async () => {
    fakeServer({
      views: [{
        current: summary({
          out_of_date: true,
          out_of_date_reasons: ['A document was added after this summary was made.', 'Facts were reviewed after this summary was made.'],
        }),
        attempt: null,
      }],
    })
    openSummary()

    const notice = (await screen.findByText(/This summary is out of date/)).closest('.notice') as HTMLElement
    expect(notice).toHaveTextContent(
      'This summary is out of date. A document was added after this summary was made. Facts were reviewed after this summary was made.',
    )
    expect(within(notice).getByRole('button', { name: 'Generate new summary' })).toBeInTheDocument()
  })

  it('shows the server’s words when it refuses a new summary', async () => {
    fakeServer({
      views: [{ current: null, attempt: null }],
      generate: Response.json({ detail: 'There are no approved or corrected facts to summarize yet.' }, { status: 409 }),
    })
    openSummary()

    fireEvent.click(await screen.findByRole('button', { name: 'Generate summary' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('There are no approved or corrected facts to summarize yet.')
  })

  it('copies the summary with its sources for a clinic note, and prints', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    fakeServer({ views: [{ current: summary(), attempt: null }] })
    openSummary()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clinic note' }))

    expect(await screen.findByText('Copied to the clipboard, with its sources.')).toBeInTheDocument()
    const text = writeText.mock.calls[0][0]
    expect(text).toContain('written by AI from clinician-reviewed facts.')
    expect(text).toContain('Daniel Reyes has type 2 diabetes and hypertension. [1]\n')
    expect(text).toContain('atorvastatin 40 mg at night. [1][2]\n')
    expect(text).toMatch(/Sources:\n\[1\] discharge_lakeview\.pdf, page 2\n\[2\] rx_northside\.pdf, page 1$/)

    fireEvent.click(screen.getByRole('button', { name: 'Print' }))
    expect(print).toHaveBeenCalledOnce()
  })

  it('says it copied while a new summary is written, and not beside the new one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true })
    fakeServer({ views: [
      { current: summary(), attempt: attempt('generating') },
      { current: summary({ id: 5 }), attempt: null },
    ] })
    openSummary()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clinic note' }))
    expect(await screen.findByText('Copied to the clipboard, with its sources.')).toHaveAttribute('role', 'status')
    expect(screen.getByText(/Writing a new summary/)).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await screen.findByText('The new summary is ready: 2 sentences.')).toBeInTheDocument()
    expect(screen.queryByText('Copied to the clipboard, with its sources.')).not.toBeInTheDocument()
  })

  it('keeps the writing notice and its focus when one check on it fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fakeServer({ views: [
      { current: summary(), attempt: attempt('generating') },
      Response.json({ detail: 'The server had a problem.' }, { status: 500 }),
    ] })
    openSummary()

    const writing = (await screen.findByText(/Writing a new summary/)).closest('.summary-page__writing')
    act(() => (writing as HTMLElement).focus())
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(writing).toHaveFocus()
  })

  it('lets a nurse read the summary but not ask for one', async () => {
    fakeServer({ role: 'nurse', views: [{ current: null, attempt: null }] })
    openSummary()

    expect(await screen.findByText('A clinician can generate one once facts are approved.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Generate/ })).not.toBeInTheDocument()
  })

  it('shows the server’s message when the summary cannot load, and tries again', async () => {
    fakeServer({ views: [Response.json({ detail: 'Patient not found.' }, { status: 404 }), { current: null, attempt: null }] })
    openSummary()

    expect(await screen.findByRole('alert')).toHaveTextContent('Patient not found.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No summary yet')).toBeInTheDocument()
  })
})
