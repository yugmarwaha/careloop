import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from '../../routes'
import { fakePortal, portalDocument, type PortalAnswers } from './portal.testing'

function openDocuments(answers: PortalAnswers) {
  const sent = fakePortal(answers)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal/documents'] })} />)
  return sent
}

const DOCUMENTS = [
  portalDocument(3, 1, { doc_type: 'prescription', dated_by: 'upload', document_date: '2026-12-04', state: 'being_read', item_count: 0, verified_count: 0 }),
  portalDocument(2, 5, { filename: 'labs_1002.pdf', item_count: 5, verified_count: 3, added_by_name: 'Priya Nair', added_by_role: 'clinician' }),
  portalDocument(1, 60, { doc_type: 'unknown', document_date: '2026-06-03', state: 'checking', item_count: 0, verified_count: 0 }),
]

describe('the portal Documents page', () => {
  it('offers "This is not my document." first, and sends the concern about the document', async () => {
    const sent = openDocuments({ documents: DOCUMENTS })
    const labs = (await screen.findAllByRole('article'))[1]

    fireEvent.click(within(labs).getByRole('button', { name: 'Something looks wrong with Lab report, 2 Oct 2026' }))
    const box = within(labs).getByRole('textbox')
    expect(box).toHaveValue('This is not my document.')
    fireEvent.click(within(labs).getByRole('button', { name: 'Send to my clinic' }))

    await waitFor(() => expect(screen.getByText('Sent to your clinic.')).toHaveAttribute('role', 'status'))
    await waitFor(() => expect(within(labs).getByText(/You told the clinic about this on/)).toHaveFocus())
    expect(sent.find((r) => r.method === 'POST')?.body).toEqual({ document_id: 2, message: 'This is not my document.' })
  })
})
