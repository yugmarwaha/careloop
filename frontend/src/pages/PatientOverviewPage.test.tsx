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
  it('says there is none yet, and offers Make only to a clinician', async () => {
    fakeServer('clinician', [{ current: null, attempt: null }])
    openTab()

    expect(await screen.findByText('No patient overview yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make patient overview' })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Patient overview' })).toHaveAttribute('aria-current', 'page')
  })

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

    expect(await screen.findByRole('region', { name: 'What the patient will read' })).toHaveTextContent(
      'Your records list metformin 500 mg. Your records list a penicillin allergy.')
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
    expect(screen.getByRole('button', { name: 'Approve for patient' })).toBeDisabled()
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

  it('lets a nurse read it and its blockers, with no Make or Approve', async () => {
    fakeServer('nurse', [{ current: overview({ approval_blockers: [OPEN_CONFLICT] }), attempt: null }])
    openTab()

    expect(await screen.findByRole('region', { name: 'What the patient will read' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Approval' })).toHaveTextContent(OPEN_CONFLICT)
    expect(screen.queryByRole('button', { name: 'Make patient overview' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Approve for patient' })).toBeNull()
  })

  it("shows a failed attempt's reason, and markup in a sentence as text", async () => {
    fakeServer('clinician', [{
      current: overview({ sentences: [{ text: 'Your <b>records</b> list it.', citations: [CITATION] }] }),
      attempt: {
        id: 9, status: 'failed', requested_by_name: 'Priya Nair', created_at: '2026-12-05T09:00:00Z',
        failure_reason: 'The overview could not be made. The AI service did not respond after 3 attempts. The last overview is unchanged. Make a new one to try again.',
      },
    }])
    openTab()

    expect(await screen.findByText(/The overview could not be made/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'What the patient will read' })).toHaveTextContent('Your <b>records</b> list it.')
    expect(document.querySelector('.patient-overview-page b')).toBeNull()
  })
})
