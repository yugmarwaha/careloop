import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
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
  afterEach(() => localStorage.removeItem('careloop.language'))

  it('shows the original, date source, uploader and state together for each card', async () => {
    openDocuments({ documents: DOCUMENTS })
    const [reading, ready, checking] = await screen.findAllByRole('article')
    expect(reading).toHaveTextContent('Added on 4 Dec 2026')
    expect(reading).toHaveTextContent('Being read')
    expect(reading).not.toHaveTextContent(/items verified/)
    expect(ready).toHaveTextContent('2 Oct 2026')
    expect(ready).not.toHaveTextContent('Added on')
    expect(ready).toHaveTextContent('Added by Priya Nair, Clinician')
    expect(ready).toHaveTextContent('Ready')
    expect(ready).toHaveTextContent('3 of 5 items verified')
    expect(within(ready).getByRole('link', { name: 'labs_1002.pdf' }))
      .toHaveAttribute('href', '/api/portal/documents/2/file')
    expect(checking).toHaveTextContent('Your clinic is checking this file')
    expect(checking).not.toHaveTextContent(/items verified/)
  })

  it('keeps a long filename intact and distinguishes files with the same type and day', async () => {
    const filename = 'Regional_Outpatient_Diagnostic_Laboratory_20261002_<final>_approved.pdf'
    openDocuments({ documents: [portalDocument(8, 1, { filename, item_count: 1 }), portalDocument(4, 2, { open_concern: true })] })
    const [first, second] = await screen.findAllByRole('article')
    expect(within(first).getByRole('link', { name: filename })).toHaveAttribute('href', '/api/portal/documents/8/file')
    expect(within(first).getByRole('button')).toHaveAccessibleName('Something looks wrong with ' + filename)
    expect(first).toHaveTextContent('1 of 1 item verified')
    expect(within(second).getByRole('link')).toHaveAttribute('href', '/api/portal/documents/4/file')
    expect(within(second).queryByRole('button')).toBeNull()
    expect(second).toHaveTextContent(/You told the clinic/)
  })

  it('shows Spanish processing states and preserves the original filename', async () => {
    localStorage.setItem('careloop.language', 'es')
    openDocuments({ documents: DOCUMENTS })
    const [reading, ready, checking] = await screen.findAllByRole('article')
    expect(reading).toHaveTextContent('Agregado el')
    expect(reading).toHaveTextContent('En lectura')
    expect(ready).toHaveTextContent('3 de 5 elementos verificados')
    expect(ready).toHaveTextContent('labs_1002.pdf')
    expect(checking).toHaveTextContent('Tu clínica está revisando este archivo')
  })

  it('shows the empty state with the disclaimer and no concern actions', async () => {
    openDocuments({})
    expect(await screen.findByText('Your clinic has not added any documents yet.')).toBeVisible()
    expect(screen.getByText(/It is not medical advice/)).toBeVisible()
    expect(screen.queryByRole('article')).toBeNull()
  })

  it('offers "This is not my document." first, and sends the concern about the document', async () => {
    const sent = openDocuments({ documents: DOCUMENTS })
    const labs = (await screen.findAllByRole('article'))[1]

    fireEvent.click(within(labs).getByRole('button', { name: 'Something looks wrong with labs_1002.pdf' }))
    const box = screen.getByRole('textbox', { name: /Message to your clinic/ })
    expect(box).toHaveValue('This is not my document.')
    fireEvent.click(screen.getByRole('button', { name: 'Review message' }))
    expect(sent.some((request) => request.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => expect(screen.getByText('Sent to your clinic.')).toHaveAttribute('role', 'status'))
    await waitFor(() => expect(within(labs).getByText(/You told the clinic about this on/)).toHaveFocus())
    expect(sent.find((r) => r.method === 'POST')?.body).toEqual({ document_id: 2, message: 'This is not my document.' })
  })
})
