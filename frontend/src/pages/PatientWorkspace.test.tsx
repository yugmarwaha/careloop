import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Patient } from '../api/client'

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

/** The tabs' words, badges included, once the heading has loaded. */
async function tabWords(): Promise<string[]> {
  await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })
  const tabs = screen.getByRole('navigation', { name: 'Patient record' })
  return within(tabs).getAllByRole('link').map((tab) => tab.textContent ?? '')
}

const BUSY: Patient = {
  ...DANIEL, waiting_count: 4, open_conflict_count: 2, failed_document_count: 1, summary_status: 'out_of_date',
}

describe('the patient workspace heading', () => {
  it('shows the patient’s name, MRN, age, sex and birth date, as in mock-up 3', async () => {
    fakeServer(DANIEL)
    openWorkspace()

    expect(await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })).toBeInTheDocument()
    // Labelled fields in NIST order since the redesign (record sbhargava24/023), so the
    // words changed from "MRN · age · sex · born".
    const identity = screen.getByText('SYN-00412').closest('.patient-header__identity')
    expect(identity).toHaveTextContent('Born 2 Mar 1968 (58 y) Sex Male MRN SYN-00412')
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Patients / Daniel Reyes')
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Patients' })).toHaveAttribute('href', '/patients')
    // The browser title names the open tab, since every tab shares the heading.
    await waitFor(() => expect(document.title).toBe('Timeline – Daniel Reyes – CareLoop'))
  })

  it('leaves out an age and sex that are not known', async () => {
    fakeServer({ ...DANIEL, date_of_birth: null, age: null, sex: null })
    openWorkspace()

    await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })
    // Only the MRN chip is left: no Born, Age or Sex chip for what is not known.
    expect(screen.getByText('SYN-00412').closest('.patient-header__identity')).toHaveTextContent(/^MRN SYN-00412$/)
  })

  it('shows the not-found page for a patient the user cannot see', async () => {
    fakeServer(Response.json({ detail: 'Patient not found.' }, { status: 404 }))
    openWorkspace()

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Timeline' })).not.toBeInTheDocument()
  })

  it('keeps the tabs working when only the heading fails', async () => {
    fakeServer(Response.json({ detail: 'The server had a problem.' }, { status: 500 }))
    openWorkspace()

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(screen.getByRole('heading', { level: 1, name: 'Patient' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText(/Nothing on the timeline yet/)).toBeInTheDocument()
  })

  it('loads the patient again on Try again', async () => {
    let fail = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/auth/me') {
        return Response.json({ id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' })
      }
      if (url === '/api/patients/5') {
        return fail ? Response.json({ detail: 'The server had a problem.' }, { status: 500 }) : Response.json(DANIEL)
      }
      if (url === '/api/patients/5/timeline') return Response.json([])
      return Response.json({ detail: 'Not found' }, { status: 404 })
    }))
    openWorkspace()

    await screen.findByRole('alert')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

// The header's work strip is gone: the counts live on the tabs alone (decision
// ymarwaha/034), as solid count pills read with their words.
describe('the tab badges', () => {
  it('puts what waits on the tabs, read with their words, and no work strip in the header', async () => {
    fakeServer(BUSY)
    openWorkspace()

    expect(await screen.findByRole('link', { name: 'Facts 4 to review' })).toHaveAttribute('href', '/patients/5/facts')
    expect(await tabWords()).toEqual([
      'Documents 1 failed', 'Facts 4 to review', 'Possible conflicts 2 open', 'Timeline', 'Summary Out of date',
      'Patient overview',
    ])
    expect(screen.queryByRole('term')).not.toBeInTheDocument()
  })

  it('gives each count its meaning’s tone: AI for facts, caution for conflicts and Failed', async () => {
    fakeServer(BUSY)
    openWorkspace()

    await screen.findByRole('link', { name: 'Facts 4 to review' })
    const tone = (name: string) => screen.getByRole('link', { name }).querySelector('.count-pill')!.className
    expect(tone('Facts 4 to review')).toBe('count-pill count-pill--ai')
    expect(tone('Possible conflicts 2 open')).toBe('count-pill count-pill--caution')
    expect(tone('Documents 1 failed')).toBe('count-pill count-pill--caution')
    expect(tone('Summary Out of date')).toBe('count-pill count-pill--caution')
  })

  it('leaves the tabs bare when nothing waits and the summary needs no look', async () => {
    fakeServer({ ...DANIEL, summary_status: 'ready' })
    openWorkspace()

    expect(await tabWords()).toEqual(['Documents', 'Facts', 'Possible conflicts', 'Timeline', 'Summary', 'Patient overview'])
  })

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

  it('is not shown while no document has failed', async () => {
    headingServer(DANIEL)
    openWorkspace()

    await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument()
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
