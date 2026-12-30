import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { FactValues, TimelineEntry } from '../api/client'

import { routes } from '../routes'
import { answerWorkspace } from './workspace.testing'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

function fact(id: number, values: Partial<FactValues> & Pick<FactValues, 'kind' | 'name'>, corrected = false) {
  return { id, kind: values.kind, corrected, values: { ...NONE, ...values } }
}

const TIMELINE: TimelineEntry[] = [
  {
    document_id: 1, filename: 'discharge_lakeview.pdf', doc_type: 'discharge_summary',
    date: '2026-09-14', dated_by: 'document', waiting_count: 0,
    facts: [
      fact(3, { kind: 'diagnosis', name: 'type 2 diabetes' }),
      fact(4, { kind: 'diagnosis', name: 'hypertension' }),
      fact(2, { kind: 'allergy', name: 'penicillin' }),
      fact(1, { kind: 'medication', name: 'metformin', dose: 1000, dose_unit_text: 'mg', frequency: 'once daily' }, true),
    ],
  },
  {
    document_id: 3, filename: 'rx_northside.jpg', doc_type: 'prescription',
    date: '2026-10-05', dated_by: 'upload', waiting_count: 1,
    facts: [fact(7, { kind: 'medication', name: 'amoxicillin', dose: 500, dose_unit_text: 'mg' })],
  },
  {
    document_id: 2, filename: 'labs_1020.pdf', doc_type: 'lab_report',
    date: '2026-10-20', dated_by: 'document', waiting_count: 2, facts: [],
  },
]

function fakeServer(timeline: TimelineEntry[] | Response) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: 'clinician' })
    }
    if (url === '/api/patients/5/facts') return Response.json([
      { id: 1, document_id: 1, status: 'corrected', current: { kind: 'medication' }, extracted: { page: 2, quote: 'Metformin daily' } },
      { id: 3, document_id: 1, status: 'approved', current: { kind: 'diagnosis' }, extracted: { page: 1, quote: 'Type 2  diabetes' } },
      { id: 4, document_id: 1, status: 'pending', current: { kind: 'diagnosis' }, extracted: { page: 1, quote: 'unconfirmed' } },
    ])
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === '/api/patients/5/timeline') return timeline instanceof Response ? timeline : Response.json(timeline)
    return Response.json({ detail: 'Not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
}

function openTimeline() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/timeline'] })} />)
}

describe('the Timeline tab', () => {
  it('lists each document oldest first, with its accepted facts by kind', async () => {
    fakeServer(TIMELINE)
    openTimeline()

    const entries = within(await screen.findByRole('list', {name: 'Document dates'})).getAllByRole('listitem')
    expect(entries.map((entry) => entry.querySelector('time')?.getAttribute('datetime'))).toEqual([
      '2026-09-14', '2026-10-05', '2026-10-20',
    ])
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('aria-current', 'page')

    // The date, the document's type and file, then each kind's facts with who decided them.
    const discharge = screen.getByRole('article', { name: 'discharge_lakeview.pdf' })
    expect(discharge).toHaveTextContent('14 Sep 2026')
    expect(discharge).toHaveTextContent('Discharge summary')
    expect((await screen.findByText('Metformin daily')).closest('a')).toHaveAttribute('href', expect.stringContaining('#page=2'))
    expect(screen.queryByText('unconfirmed')).toBeNull()
    // A quote that matches the fact is not repeated, but its page stays one click away.
    expect(discharge.querySelectorAll('q')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Open source, p. 1' })).toHaveAttribute('href', expect.stringContaining('#page=1'))
    const groups = within(discharge).getAllByRole('term').map((term) => [
      term.textContent,
      ...[...term.nextElementSibling!.querySelectorAll('.timeline-fact')].map((chip) => chip.textContent?.trim()),
    ])
    expect(groups).toEqual([
      ['Diagnoses', 'type 2 diabetes Verified', 'hypertension Verified'],
      ['Allergy', 'penicillin Verified'],
      ['Medication', 'metformin 1000 mg once daily Corrected'],
    ])
  })

  it('selects dates and links outstanding review to the selected document', async () => {
    fakeServer(TIMELINE)
    openTimeline()
    fireEvent.click(await screen.findByRole('button', {name: /rx_northside.jpg/}))
    expect(screen.getByRole('article')).toHaveTextContent('Upload date')
    expect(screen.getByRole('link', {name: '1 fact waiting for review'})).toHaveAttribute('href', '/patients/5/facts?document=3')
    fireEvent.click(screen.getByRole('button', {name: 'Oldest first'}))
    expect(screen.getByRole('article')).toHaveTextContent('Nothing verified yet.')
    expect(screen.getByRole('link', {name: '2 facts waiting for review'})).toHaveAttribute('href', '/patients/5/facts?document=2')
  })

  it('shows the server’s message when the timeline cannot load', async () => {
    fakeServer(Response.json({ detail: 'Patient not found.' }, { status: 404 }))
    openTimeline()

    expect(await screen.findByRole('alert')).toHaveTextContent('Patient not found.')
  })
})
