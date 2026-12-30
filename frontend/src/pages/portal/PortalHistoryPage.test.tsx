import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { api, type HistoryEntry } from '../../api/client'
import { routes } from '../../routes'
import { fakePortal, portalDocument, portalItem } from './portal.testing'

const HISTORY: HistoryEntry[] = [
  {
    document: portalDocument(3, 1, {
      doc_type: 'prescription',
      document_date: '2026-12-04',
      state: 'being_read',
    }),
    items: [],
  },
  {
    document: portalDocument(2, 5, { document_date: '2026-10-02' }),
    items: [
      portalItem({
        fact_id: 7,
        kind: 'lab_result',
        name: 'HbA1c',
        value: 7.2,
        value_unit_text: '%',
        verification: 'not_yet_verified',
        verified_by_name: null,
        verified_at: null,
      }),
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
    expect(entries.map((entry) => entry.getAttribute('aria-label'))).toEqual([
      'Prescription, 4 Dec 2026',
      'Lab report, 2 Oct 2026',
      'Lab report, 3 Jun 2026',
    ])
    expect(screen.getByText('Daniel Reyes · Newest first')).toBeVisible()
    expect(entries[0]).toHaveTextContent('Being read')
    expect(entries[2]).toHaveTextContent('Your clinic is checking this file')
    expect(entries.map((entry) => within(entry).getByRole('link').getAttribute('href'))).toEqual([
      '/api/portal/documents/3/file',
      '/api/portal/documents/2/file',
      '/api/portal/documents/1/file',
    ])
    const labs = entries[1]
    const original = within(labs).getByRole('link', { name: /Open original.*Lab report, 2 Oct 2026/ })
    expect(original).toHaveAttribute('target', '_blank')
    expect(original).toHaveAttribute('rel', 'noreferrer')
    expect(labs).toHaveTextContent('Added by Nkem Okafor, Nurse')
    expect(within(labs).getByRole('article', { name: 'HbA1c' })).toHaveTextContent('Not yet verified')
    expect(within(labs).getByRole('article', { name: 'type 2 diabetes' })).toHaveTextContent(
      'Verified by clinicianDr. Priya Nair, 3 Dec 2026',
    )
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps hidden amounts and quotes out of the timeline and shows corrections and conflicts', async () => {
    openHistory([
      {
        document: portalDocument(1, 1, { dated_by: 'upload' }),
        items: [
          portalItem({
            name: '<b>aspirin</b>',
            amount_hidden: true,
            active: false,
            verification: 'not_yet_verified',
            in_open_conflict: true,
            verified_by_name: null,
            verified_at: null,
          }),
          portalItem({ fact_id: 2, name: 'penicillin', kind: 'allergy', corrected: true }),
          portalItem({
            fact_id: 3,
            kind: 'lab_result',
            name: 'Glucose',
            value: 142,
            value_unit_text: 'mg/dL',
            value_text: '142 mg/dL',
            amount_hidden: true,
            verification: 'not_yet_verified',
            verified_by_name: null,
            verified_at: null,
          }),
        ],
      },
    ])
    const doc = await screen.findByRole('region', { name: 'Lab report, added on 2 Oct 2026' })
    expect(within(doc).getByRole('article', { name: '<b>aspirin</b>' })).toHaveTextContent(
      'See the original document for the amount',
    )
    expect(doc).not.toHaveTextContent(/500|142|mg\/dL/)
    expect(within(doc).getByRole('article', { name: 'Glucose' })).toHaveTextContent(
      'See the original document for the amount',
    )
    expect(doc).toHaveTextContent('2 times a day · by mouth · Stopped')
    expect(doc).toHaveTextContent(/records do not agree/)
    expect(doc).toHaveTextContent(/clinician corrected/)
  })

  it('retries a failed load and explains an empty history', async () => {
    const history = vi.spyOn(api.portal, 'history').mockRejectedValueOnce(new Error('Offline'))
    try {
      openHistory([])
      fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
      expect(await screen.findByText('No records yet')).toBeVisible()
      expect(history).toHaveBeenCalledTimes(2)
      expect(screen.getByText(/not medical advice/)).toBeVisible()
    } finally {
      history.mockRestore()
    }
  })

  it('labels upload dates and ready documents without items in Spanish', async () => {
    localStorage.setItem('careloop.language', 'es')
    try {
      openHistory([{ document: portalDocument(1, 2, { dated_by: 'upload', item_count: 0 }), items: [] }])
      expect(
        await screen.findByRole('region', { name: /Informe de laboratorio, agregado el 2 oct/ }),
      ).toBeVisible()
      expect(screen.getByText('No se leyeron datos de este archivo.')).toBeVisible()
    } finally {
      localStorage.removeItem('careloop.language')
    }
  })
})
