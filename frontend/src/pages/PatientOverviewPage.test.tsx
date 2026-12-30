import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PatientOverview, PatientOverviewView, Role } from '../api/client'
import { routes } from '../routes'
import { POLL_MS } from './SummaryPage'
import { answerWorkspace } from './workspace.testing'

const CITATION = { fact_id: 1, document_id: 3, document_filename: 'discharge_lakeview.pdf', page: 2 }

function overview(extra: Partial<PatientOverview> = {}): PatientOverview {
  return {
    id: 8, requested_by_name: 'Priya Nair', created_at: '2026-12-04T09:00:00Z',
    finished_at: '2026-12-04T09:01:00Z', out_of_date: false, out_of_date_reasons: [],
    sentences: [
      { text: 'Your records list metformin 500 mg.', citations: [CITATION] },
      { text: 'Your records list a penicillin allergy.', citations: [{ ...CITATION, fact_id: 2 }] },
    ],
    dropped_count: 1, approved_by_name: null, approved_at: null, approved: false,
    approval_blockers: [], ...extra,
  }
}

const OPEN_CONFLICT = '1 possible conflict is still open. Resolve it first.'

/** A fake backend for patient 5. `views` are the answers to the overview's GET, in turn,
 * the last one repeated. Make and approve answer the next view. */
function fakeServer(role: Role, views: PatientOverviewView[]) {
  const calls: string[] = []
  let read = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'p@clinic.example', full_name: role === 'clinician' ? 'Priya Nair' : 'Nkem Okafor', role })
    }
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === '/api/patients/5/patient-overview') return Response.json(views[Math.min(read++, views.length - 1)])
    if (url === '/api/patients/5/patient-overviews' && method === 'POST') {
      return Response.json(views[Math.min(read++, views.length - 1)], { status: 202 })
    }
    if (url === '/api/patients/5/patient-overviews/8/approval' && method === 'POST') {
      return Response.json(views[Math.min(read++, views.length - 1)])
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  return calls
}

function openTab() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/patient-overview'] })} />)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the Patient overview tab', () => {
  it('makes an overview and follows it until it is written', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const generating = { id: 9, status: 'generating' as const, failure_reason: null, requested_by_name: 'Priya Nair', created_at: '2026-12-05T09:00:00Z' }
    const calls = fakeServer('clinician', [
      { current: null, attempt: null },
      { current: null, attempt: generating },
      { current: overview(), attempt: null },
    ])
    openTab()

    fireEvent.click(await screen.findByRole('button', { name: 'Make patient overview' }))
    expect(await screen.findByText(/Writing an overview from the verified facts/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make patient overview' })).toBeDisabled()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

    const pairs = within(await screen.findByRole('region', { name: 'What the patient will read' })).getAllByRole('listitem')
    overview().sentences.forEach((sentence, index) => {
      expect(pairs[index]).toHaveTextContent(sentence.text)
      expect(pairs[index]).toHaveTextContent('discharge_lakeview.pdf · p. 2')
      expect(within(pairs[index]).getByRole('button')).toBeInTheDocument()
    })
    expect(screen.getByText('The new overview is ready to check.')).toHaveAttribute('role', 'status')
    expect(calls).toContain('POST /api/patients/5/patient-overviews')
  })

  it('shows the sources and dropped sentences to staff, and lists the blockers with Approve disabled', async () => {
    fakeServer('clinician', [{ current: overview({ approval_blockers: [OPEN_CONFLICT] }), attempt: null }])
    openTab()

    const sources = await screen.findByRole('region', { name: 'Sources, for staff' })
    expect(within(sources).getAllByRole('listitem')).toHaveLength(2)
    expect(sources).toHaveTextContent('1 sentence was removed by the checks')
    expect(screen.getByRole('region', { name: 'Approval' })).toHaveTextContent(OPEN_CONFLICT)
    expect(screen.getByRole('link', { name: 'Review conflicts' })).toHaveAttribute('href', '/patients/5/conflicts')
    expect(within(sources).getAllByText('Staff source')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Approve for patient' })).toBeDisabled()
  })

  it('blocks an outdated draft even when the blocker list is empty', async () => {
    fakeServer('clinician', [{ current: overview({ out_of_date: true }), attempt: null }])
    openTab()
    expect(await screen.findByRole('button', { name: 'Approve for patient' })).toBeDisabled()
    expect(screen.queryByRole('link', { name: 'Review conflicts' })).not.toBeInTheDocument()
  })

  it('approves, says so, and reloads the heading', async () => {
    const calls = fakeServer('clinician', [
      { current: overview(), attempt: null },
      { current: overview({ approved: true, approved_by_name: 'Priya Nair', approved_at: '2026-12-05T10:00:00Z' }), attempt: null },
    ])
    openTab()

    fireEvent.click(await screen.findByRole('button', { name: 'Approve for patient' }))

    const line = await screen.findByText(/Approved by Priya Nair on 5 Dec 2026. The patient sees it in their portal./)
    await waitFor(() => expect(line).toHaveFocus())
    expect(screen.getByText('Approved. The patient sees it in their portal.')).toHaveAttribute('role', 'status')
    expect(calls).toContain('POST /api/patients/5/patient-overviews/8/approval')
    await waitFor(() => expect(calls.filter((c) => c === 'GET /api/patients/5').length).toBeGreaterThan(1))
    expect(screen.queryByRole('button', { name: 'Approve for patient' })).toBeNull()
  })

  it('says beside Approve why an approval was refused', async () => {
    fakeServer('clinician', [{ current: overview(), attempt: null }])
    const server = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
      url.endsWith('/approval') ? Response.json({ detail: 'A newer overview exists.' }, { status: 409 }) : server(url, init)))
    openTab()

    const approve = await screen.findByRole('button', { name: 'Approve for patient' })
    fireEvent.click(approve)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('A newer overview exists.')
    expect(approve.closest('section')).toContainElement(alert)
  })

  it('keeps the writing notice and its focus when one check on it fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fakeServer('clinician', [{ current: overview(), attempt: {
      id: 9, status: 'generating', failure_reason: null, requested_by_name: 'Priya Nair', created_at: '2026-12-05T09:00:00Z',
    } }])
    const server = globalThis.fetch
    let checks = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
      url.endsWith('/patient-overview') && ++checks > 1
        ? Response.json({ detail: 'The server had a problem.' }, { status: 500 }) : server(url, init)))
    openTab()

    const writing = (await screen.findByText(/Writing an overview/)).closest('.patient-overview-page__writing')
    act(() => (writing as HTMLElement).focus())
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(writing).toHaveFocus()
  })
})
