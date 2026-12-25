import { render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { HistoryEntry } from '../../api/client'
import { routes } from '../../routes'
import { fakePortal, portalDocument, portalItem } from './portal.testing'

const HISTORY: HistoryEntry[] = [
  { document: portalDocument(3, 1, { doc_type: 'prescription', document_date: '2026-12-04', state: 'being_read' }), items: [] },
  {
    document: portalDocument(2, 5, { document_date: '2026-10-02' }),
    items: [
      portalItem({ fact_id: 7, kind: 'lab_result', name: 'HbA1c', value: 7.2, value_unit_text: '%', verification: 'not_yet_verified', verified_by_name: null, verified_at: null }),
      portalItem({ fact_id: 8, kind: 'diagnosis', name: 'type 2 diabetes' }),
    ],
  },
  { document: portalDocument(1, 60, { document_date: '2026-06-03', state: 'checking' }), items: [] },
]

function openHistory(history: HistoryEntry[]) {
  fakePortal({ history })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal/history'] })} />)
}

describe('the portal History page', () => {
  it('lists each document newest first, with its items and who verified them', async () => {
    openHistory(HISTORY)

    const entries = await screen.findAllByRole('region')
    expect(entries.map((entry) => within(entry).getAllByRole('heading')[0].textContent)).toEqual([
      'Prescription, 4 Dec 2026', 'Lab report, 2 Oct 2026', 'Lab report, 3 Jun 2026',
    ])
    const labs = entries[1]
    expect(labs).toHaveTextContent('Added by Nkem Okafor, Nurse')
    expect(within(labs).getByRole('article', { name: 'HbA1c' })).toHaveTextContent('Not yet verified')
    expect(within(labs).getByRole('article', { name: 'type 2 diabetes' }))
      .toHaveTextContent('Verified by clinicianDr. Priya Nair, 3 Dec 2026')
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page')
  })

  it('says a document is still being read, and a failed one is being checked', async () => {
    openHistory(HISTORY)
    const [rx, , old] = await screen.findAllByRole('region')
    expect(rx).toHaveTextContent('Your clinic is still reading this document.')
    expect(old).toHaveTextContent('Your clinic is checking this file')
  })

  it('shows markup in an item name as text', async () => {
    openHistory([{ document: portalDocument(2, 5), items: [portalItem({ name: '<b>metformin</b>' })] }])
    expect(await screen.findByRole('heading', { name: '<b>metformin</b>' })).toBeInTheDocument()
    expect(document.querySelector('main article b')).toBeNull()
  })
})
