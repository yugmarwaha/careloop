import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Patient } from '../api/client'

import PatientWorkspace from './PatientWorkspace'
import { useChartEvidence, useFactDecided, useReloadPatient } from './workspace'
import { routes } from '../routes'
import { POLL_MS } from './DocumentsPage'
import { answerWorkspace, TEST_PATIENT as DANIEL } from './workspace.testing'

/** A backend with a signed-in nurse, an empty timeline, and `patient` as the answer to
 * `GET /patients/5`. */
function fakeServer(patient: Patient | Response) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') {
      return Response.json({ id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' })
    }
    const heading = answerWorkspace(url, patient)
    if (heading) return heading
    if (url === '/api/patients/5/timeline') return Response.json([])
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
}

function openWorkspace(tab = 'timeline') {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/patients/5/${tab}`] })} />)
}

const BUSY: Patient = {
  ...DANIEL, waiting_count: 4, open_conflict_count: 2, failed_document_count: 1, summary_status: 'out_of_date',
}

describe('the patient workspace heading', () => {
  it('keeps the tabs working when only the heading fails', async () => {
    fakeServer(Response.json({ detail: 'The server had a problem.' }, { status: 500 }))
    openWorkspace()

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(screen.getByRole('heading', { level: 1, name: 'Patient' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText(/Nothing on the timeline yet/)).toBeInTheDocument()
  })
})

// The header's work strip is gone: the counts live on the tabs alone (decision
// ymarwaha/034), as solid count pills read with their words.
describe('the tab badges', () => {
  it("counts the patient's open concerns on the Documents tab, a pill beside the failed one", async () => {
    fakeServer({ ...BUSY, open_concern_count: 2 })
    openWorkspace()

    // Conflicts also read "2 open", so the concerns' pill names what it counts.
    const documents = await screen.findByRole('link', { name: 'Documents 1 failed 2 open (Patient concerns)' })
    expect(documents).toHaveAttribute('href', '/patients/5/documents')
    expect([...documents.querySelectorAll('.count-pill')].map((pill) => pill.className)).toEqual([
      'count-pill count-pill--caution', 'count-pill count-pill--caution',
    ])
  })
})

describe('the Failed documents signal', () => {
  /** A backend whose `GET /patients/5` answers each of `answers` in turn, then the last
   * again; it returns how many times the heading was loaded. */
  function headingServer(...answers: Patient[]) {
    const loads = { count: 0 }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/auth/me') {
        return Response.json({ id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' })
      }
      if (url === '/api/patients/5') {
        loads.count += 1
        return Response.json(answers[Math.min(loads.count, answers.length) - 1])
      }
      if (url === '/api/patients/5/timeline') return Response.json([])
      if (url === '/api/patients/5/documents') return Response.json([])
      return Response.json({ detail: 'Not found' }, { status: 404 })
    }))
    return loads
  }

  it('is announced on any tab when a document failed, and links to Documents', async () => {
    headingServer({ ...DANIEL, failed_document_count: 2 })
    openWorkspace()

    // The status region is on the page from the start, so the sentence is announced.
    const announced = await screen.findByText(/2 documents could not be read\./)
    expect(announced).toHaveAttribute('role', 'status')
    expect(announced).toHaveTextContent('The reasons and Retry are on the Documents tab.')
    fireEvent.click(screen.getByRole('link', { name: 'Documents 2 failed' }))

    expect(await screen.findByRole('link', { name: 'Documents 2 failed' })).toHaveAttribute('aria-current', 'page')
    // The words do not change with the tab, so switching tabs announces nothing new.
    expect(screen.getByText(/2 documents could not be read\./)).toHaveTextContent(
      '2 documents could not be read. The reasons and Retry are on the Documents tab.',
    )
  })

  it('appears when a document still being read fails, and stops checking after', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const loads = headingServer(
      { ...DANIEL, reading_document_count: 1 },
      { ...DANIEL, failed_document_count: 1 },
    )
    openWorkspace()

    await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await screen.findByText(/1 document could not be read\./)).toBeInTheDocument()

    const settled = loads.count
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(loads.count).toBe(settled)
    vi.useRealTimers()
  })
})

function DecisionProbe() {
  const reload = useReloadPatient()
  const decided = useFactDecided()
  const facts = useChartEvidence()
  return <>
    <button onClick={reload}>Refresh {facts.filter(f => f.status === 'approved').length} approved</button>
    <button onClick={decided}>Decide</button>
  </>
}

it.each(['rejected', 'unavailable'])('invalidates evidence when counts stay fixed and a fact is %s', async outcome => {
  let first = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/patients/5') return Response.json(DANIEL)
    if (!first && outcome === 'unavailable') return Response.json({}, { status: 503 })
    const status = first ? 'approved' : outcome
    first = false
    return Response.json([{ id: 1, status, extracted: {page: 1}, current: { kind: 'allergy', name: 'latex' } }])
  }))
  render(<RouterProvider router={createMemoryRouter([{
    path: '/patients/:patientId', element: <PatientWorkspace />, children: [{ index: true, element: <DecisionProbe /> }],
  }], { initialEntries: ['/patients/5'] })} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh 1 approved' }))
  expect(await screen.findByRole('button', { name: 'Refresh 0 approved' }, { timeout: 1200 })).toBeInTheDocument()
  expect(screen.queryByText('latex')).not.toBeInTheDocument()
  expect(await screen.findByText(outcome === 'unavailable' ? /Allergies unavailable/ : /Allergies not recorded/)).toBeInTheDocument()
})

// Dropping the evidence on every reload blinked the allergies and moved the tabs.
it('keeps evidence on screen through an ordinary reload, and drops it once a fact is decided', async () => {
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/patients/5') return Response.json(DANIEL)
    if (++asked > 1) return new Promise<Response>(() => {})
    return Response.json([{ id: 1, status: 'approved', extracted: { page: 1 }, current: { kind: 'allergy', name: 'latex' } }])
  }))
  render(<RouterProvider router={createMemoryRouter([{
    path: '/patients/:patientId', element: <PatientWorkspace />, children: [{ index: true, element: <DecisionProbe /> }],
  }], { initialEntries: ['/patients/5'] })} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh 1 approved' }))
  await waitFor(() => expect(asked).toBe(2))
  expect(screen.getByRole('button', { name: 'Refresh 1 approved' })).toBeInTheDocument()
  expect(screen.getByText('latex')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Decide' }))
  expect(await screen.findByRole('button', { name: 'Refresh 0 approved' })).toBeInTheDocument()
  expect(screen.queryByText('latex')).not.toBeInTheDocument()
})

// A discarded slow answer left Summary and Patient overview loading while documents were read.
it('takes an answer that a later request overtook, and never an older one after it', async () => {
  const answers: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/patients/5'
    ? Promise.resolve(Response.json(DANIEL)) : new Promise<Response>(resolve => { answers.push(resolve) })))
  const facts = (count: number) => Response.json(Array.from({ length: count }, (_, id) => (
    { id, status: 'approved', extracted: { page: 1 }, current: { kind: 'diagnosis', name: 'asthma' } })))
  render(<RouterProvider router={createMemoryRouter([{
    path: '/patients/:patientId', element: <PatientWorkspace />, children: [{ index: true, element: <DecisionProbe /> }],
  }], { initialEntries: ['/patients/5'] })} />)
  await waitFor(() => expect(answers).toHaveLength(1))
  for (const asked of [2, 3]) {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh 0 approved' }))
    await waitFor(() => expect(answers).toHaveLength(asked))
  }
  await act(async () => answers[1](facts(2)))
  expect(await screen.findByRole('button', { name: 'Refresh 2 approved' })).toBeInTheDocument()
  await act(async () => answers[0](facts(1)))
  expect(screen.getByRole('button', { name: 'Refresh 2 approved' })).toBeInTheDocument()
  await act(async () => answers[2](facts(3)))
  expect(await screen.findByRole('button', { name: 'Refresh 3 approved' })).toBeInTheDocument()
})
