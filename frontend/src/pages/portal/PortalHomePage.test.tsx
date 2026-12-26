import { render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '../../routes'
import { fakePortal, portalDocument, PROFILE, RECORD, type PortalAnswers } from './portal.testing'

function openHome(answers: PortalAnswers = {}) {
  fakePortal(answers)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal'] })} />)
}

describe('the portal Home page', () => {
  it('never reads only "None" or "No allergies" when none are listed', async () => {
    openHome({ record: { ...RECORD, allergies: [] } })

    const allergies = await screen.findByRole('region', { name: 'Allergies' })
    expect(allergies).toHaveTextContent('No allergies are listed in the records your clinic has.')
    expect(screen.queryByText(/^(None|No allergies)\.?$/)).toBeNull()
  })

  it('counts the items, lists the newest documents and the care team', async () => {
    const documents = [
      portalDocument(1, 30, { doc_type: 'discharge_summary', document_date: '2026-06-03' }),
      portalDocument(2, 2, { document_date: '2026-10-02' }),
      portalDocument(3, 3, { doc_type: 'unknown', dated_by: 'upload', document_date: '2026-12-02' }),
      ...[4, 5, 6, 7].map((id) => portalDocument(id, 40 + id)),
    ]
    openHome({ documents, me: { ...PROFILE, answered_concern_count: 1 } })

    const records = await screen.findByRole('region', { name: 'Your records' })
    expect(records).toHaveTextContent('12 items verified by your clinician, 3 not yet verified.')
    expect(within(records).getByRole('link', { name: 'Messages Your clinic answered 1 message.' }))
      .toHaveAttribute('href', '/portal/messages')
    expect(within(records).getByRole('link', { name: /^My health / })).toHaveAttribute('href', '/portal/health')
    expect(within(records).getByRole('link', { name: 'Documents 7 documents, 2 new' }))
      .toHaveAttribute('href', '/portal/documents')

    const news = within(screen.getByRole('region', { name: "What's new" })).getAllByRole('listitem')
    expect(news).toHaveLength(5)
    expect(news[0]).toHaveTextContent('Lab report, 2 Oct 2026 New')
    expect(news[1]).toHaveTextContent('Other document, added on 2 Dec 2026 New')
    expect(news[2]).toHaveTextContent('Discharge summary, 3 Jun 2026')
    expect(news[2]).not.toHaveTextContent('New')
    expect(within(news[0]).getByRole('link')).toHaveAttribute('href', '/api/portal/documents/2/file')

    const team = screen.getByRole('region', { name: 'Your care team' })
    expect(team).toHaveTextContent('Nkem Okafor, Nurse')
    expect(team).toHaveTextContent('Priya Nair, Clinician')
    expect(team).not.toHaveTextContent('@')
    expect(screen.getByText(/It is not medical advice/)).toBeInTheDocument()
  })

  it('offers Try again when the record cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url === '/api/auth/me'
        ? Response.json({ id: 6, email: 'p@patient.example', full_name: 'Daniel Reyes', role: 'patient' })
        : Response.json({ detail: 'The database is not answering.' }, { status: 503 })))
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal'] })} />)

    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
