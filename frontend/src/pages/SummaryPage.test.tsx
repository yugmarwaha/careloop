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
function fakeServer(options: { role?: Role; views: (SummaryView | Response)[]; generate?: SummaryView | Response }) {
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
 * CitationChip.css) hide the chips' buttons and popovers and the AI mark line, and show
 * each chip's "[1]". jsdom applies no print media, so this drops the same parts. */
function printedText(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.citation-chip__button, .citation-chip__popover, .summary-page__ai-mark').forEach((part) => part.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ')
}

function openSummary() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/summary'] })} />)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the Summary tab', () => {
  it('shows each sentence with its numbered sources, and the sources in order of first use', async () => {
    fakeServer({ views: [{ current: summary(), attempt: null }] })
    openSummary()

    const card = await screen.findByRole('region', { name: 'Patient record summary' })
    expect(screen.getByRole('link', { name: 'Summary' })).toHaveAttribute('aria-current', 'page')
    expect(card).toHaveTextContent('Generated 18 Oct 2026')
    expect(card).toHaveTextContent('by Priya Nair')
    // Both facts of the first sentence share one page, so it cites source 1 once.
    const chips = within(card).getAllByRole('button', { name: /^Source / })
    expect(chips.map((chip) => chip.textContent)).toEqual(['1 · p.2', '1 · p.2', '2 · p.1'])
    expect(chips[2]).toHaveAccessibleName('Source 2: rx_northside.pdf, page 1')
    // On paper the chips are "[1]", as before the chips.
    expect(printedText(card)).toContain('Daniel Reyes has type 2 diabetes and hypertension.[1]')
    expect(printedText(card)).toContain('atorvastatin 40 mg at night.[1][2]')
    expect(printedText(card)).not.toContain('Written by Gemini')
    expect(card).toHaveTextContent('Rejected and pending facts are not included. 1 sentence was removed by the citation check.')

    const sources = screen.getByRole('region', { name: 'Sources' })
    const rows = within(sources).getAllByRole('row').slice(1)
    expect(rows.map((row) => [...(row as HTMLTableRowElement).cells].map((cell) => cell.textContent))).toEqual([
      ['[1]', 'discharge_lakeview.pdf', '2', 'View'],
      ['[2]', 'rx_northside.pdf', '1', 'View'],
    ])
    expect(within(sources).getByRole('link', { name: 'View discharge_lakeview.pdf, page 2' }))
      .toHaveAttribute('href', '/api/documents/1/file#page=2')
  })

  it('marks the summary as the AI’s: a line naming the model and the facts it cites, and a rule on each sentence', async () => {
    fakeServer({ views: [{ current: summary(), attempt: null }] })
    openSummary()

    const card = await screen.findByRole('region', { name: 'Patient record summary' })
    // Facts 3, 4, 9 and 6: four distinct facts, each approved or corrected.
    expect(within(card).getByText('Written by Gemini, citing 4 clinician-verified facts')).toHaveClass('summary-page__ai-mark')
    expect(card.querySelectorAll('.summary-page__sentence')).toHaveLength(2)
  })

  it('opens a citation’s source in a popover and closes it with Escape, back on the chip', async () => {
    fakeServer({ views: [{ current: summary(), attempt: null }] })
    openSummary()

    const card = await screen.findByRole('region', { name: 'Patient record summary' })
    const chip = within(card).getByRole('button', { name: 'Source 2: rx_northside.pdf, page 1' })
    expect(chip).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(chip)

    expect(chip).toHaveAttribute('aria-expanded', 'true')
    const popover = screen.getByRole('group', { name: 'Source 2' })
    expect(popover).toHaveAttribute('id', chip.getAttribute('aria-controls'))
    expect(popover).toHaveTextContent('rx_northside.pdf · p. 1')
    // The second sentence cites one fact on this page (fact 9); the summary has no quotes.
    expect(popover).toHaveTextContent('This cites 1 clinician-verified fact from this page.')
    expect(within(popover).getByRole('link', { name: 'Open original: rx_northside.pdf, page 1' }))
      .toHaveAttribute('href', '/api/documents/3/file#page=1')

    fireEvent.keyDown(chip, { key: 'Escape' })
    expect(chip).toHaveAttribute('aria-expanded', 'false')
    expect(chip).toHaveFocus()
  })

  it('shows a sentence the model wrote as plain text, never as markup', async () => {
    // Gemini wrote the sentence from facts read out of uploaded files (RT8CP2).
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

  it('loads the heading again when a summary is asked for and when it is written', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const calls = fakeServer({
      views: [{ current: null, attempt: null }, { current: summary(), attempt: null }],
      generate: { current: null, attempt: attempt('generating') },
    })
    openSummary()
    const headingLoads = () => calls.filter((call) => call === 'GET /api/patients/5').length

    expect(await screen.findByText('No summary yet')).toBeInTheDocument()
    const before = headingLoads()
    fireEvent.click(screen.getByRole('button', { name: 'Generate summary' }))
    await screen.findByText(/Writing a new summary/)
    await waitFor(() => expect(headingLoads()).toBe(before + 1))

    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await screen.findByRole('region', { name: 'Patient record summary' })).toBeInTheDocument()
    await waitFor(() => expect(headingLoads()).toBe(before + 2))
    vi.useRealTimers()
  })

  it('moves focus to Generate again when the attempt fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const reason = 'The summary could not be made. The AI service did not respond after 3 attempts.'
    fakeServer({
      views: [{ current: summary(), attempt: null }, { current: summary(), attempt: attempt('failed', reason) }],
      generate: { current: summary(), attempt: attempt('generating') },
    })
    openSummary()

    fireEvent.click(await screen.findByRole('button', { name: 'Generate new summary' }))
    await screen.findByText(/Writing a new summary/)
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(reason)
    await waitFor(() => expect(within(alert).getByRole('button', { name: 'Generate again' })).toHaveFocus())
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

  it('shows a failed attempt’s reason beside the last good summary', async () => {
    const reason =
      'The summary could not be made. The AI service did not respond after 3 attempts. The last summary is unchanged. Try Generate again.'
    fakeServer({ views: [{ current: summary(), attempt: attempt('failed', reason) }] })
    openSummary()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(reason)
    expect(alert).toHaveTextContent('Asked for by Priya Nair on 20 Oct 2026')
    expect(alert.textContent!.match(/could not be made/g)).toHaveLength(1)
    expect(within(alert).getByRole('button', { name: 'Generate again' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Patient record summary' })).toHaveTextContent('type 2 diabetes')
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

  it('says how to copy by hand when the browser blocks the clipboard', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {
      throw new DOMException('Write permission denied.', 'NotAllowedError')
    })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fakeServer({ views: [{ current: summary(), attempt: null }] })
    openSummary()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clinic note' }))

    expect(await screen.findByText('The browser blocked copying. Select the summary and copy it instead.'))
      .toBeInTheDocument()
  })

  it('lets a nurse read the summary but not ask for one', async () => {
    fakeServer({ role: 'nurse', views: [{ current: null, attempt: null }] })
    openSummary()

    expect(await screen.findByText('A clinician can generate one once facts are approved.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Generate/ })).not.toBeInTheDocument()
  })

  it('shows the server’s message when the summary cannot load', async () => {
    fakeServer({ views: [Response.json({ detail: 'Patient not found.' }, { status: 404 })] })
    openSummary()

    expect(await screen.findByRole('alert')).toHaveTextContent('Patient not found.')
  })
})
