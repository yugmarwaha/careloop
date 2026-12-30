import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../routes'
import { fakePortal, portalDocument, PROFILE, RECORD, type PortalAnswers } from './portal.testing'

function openHome(answers: PortalAnswers = {}) {
  fakePortal(answers)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal'] })} />)
}

describe('the portal Home page', () => {
  afterEach(() => localStorage.removeItem('careloop.language'))

  it('keeps identity visible across empty sections and omits a missing birth date', async () => {
    openHome({ me: { ...PROFILE, date_of_birth: null, care_team: [], counts: { verified: 0, not_yet_verified: 0 } }, overview: null })
    const heading = await screen.findByRole('heading', { name: 'Hello, Daniel Reyes' })
    expect(screen.queryByText(/Born/)).toBeNull()
    expect(screen.getByText(/Your clinician has not written/)).toBeVisible()
    expect(screen.getByText('No items to review yet.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Updates' }))
    expect(screen.getByText('No replies yet')).toBeVisible()
    expect(screen.getByText(/Your clinic has not added/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Care team' }))
    expect(screen.getByText(/No one at your clinic/)).toBeVisible()
    expect(heading).toBeVisible()
    expect(screen.getByText('MRN SYN-00412')).toBeVisible()
  })

  it('localizes the interface while preserving approved text, names and reactions', async () => {
    localStorage.setItem('careloop.language', 'es')
    const name = 'Aleksandra Wiśniewska-Kowalczyk'
    openHome({ me: { ...PROFILE, full_name: name }, overview: {
      sentences: ['Your records list <b>penicillin</b>.'], approved_by_name: 'Jo', approved_at: '2026-10-02',
    } })
    expect(await screen.findByRole('heading', { name: 'Hola, ' + name })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Salud', pressed: true })).toBeVisible()
    expect(screen.getByText('Your records list <b>penicillin</b>.')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Alergias' })).toHaveTextContent('penicillin · rash')
  })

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

    const overview = await screen.findByRole('region', { name: 'Your overview' })
    expect(overview).toHaveTextContent('12 items verified by your clinician, 3 not yet verified.')
    expect(overview).toHaveTextContent('Verified by clinician')
    expect(overview).toHaveTextContent('Dr. Priya Nair')
    expect(within(overview).getByRole('link', { name: 'My health' })).toHaveAttribute('href', '/portal/health')
    expect(screen.getByRole('button', { name: 'Health', pressed: true })).toBeVisible()
    expect(screen.queryByRole('region', { name: "What's new" })).toBeNull()
    const updates = screen.getByRole('button', { name: 'Updates', pressed: false })
    fireEvent.click(updates)
    expect(updates).toHaveAttribute('aria-pressed', 'true')
    expect(overview).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Messages 1 reply from your clinic' }))
      .toHaveAttribute('href', '/portal/messages')
    expect(screen.getByRole('link', { name: 'All documents' })).toHaveAttribute('href', '/portal/documents')
    const news = within(screen.getByRole('region', { name: "What's new" })).getAllByRole('listitem')
    expect(news).toHaveLength(5)
    expect(within(news[0]).getByRole('link')).toHaveAccessibleName('Lab report 2 Oct 2026 New')
    expect(within(news[1]).getByRole('link')).toHaveAccessibleName('Other document Added on 2 Dec 2026 New')
    expect(within(news[2]).getByRole('link')).toHaveAccessibleName('Discharge summary 3 Jun 2026')
    expect(news[2]).not.toHaveTextContent('New')
    expect(within(news[0]).getByRole('link')).toHaveAttribute('href', '/api/portal/documents/2/file')

    fireEvent.click(screen.getByRole('button', { name: 'Care team' }))
    expect(screen.getByText('Born 2 Mar 1961')).toBeVisible()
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
