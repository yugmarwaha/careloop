import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Concern } from '../../api/client'
import { routes } from '../../routes'
import { concern, fakePortal } from './portal.testing'

function openMessages(concerns: Concern[]) {
  fakePortal({ concerns })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal/messages'] })} />)
}

describe('the portal Messages page', () => {
  it('shows a waiting message, then an answered one with its author', async () => {
    openMessages([
      concern({ fact_id: 1, message: 'I take 850 mg.' }, { id: 2, created_at: '2026-12-05T09:00:00Z' }),
      concern({ document_id: 3, message: 'This is not my document.' }, {
        id: 1, fact_name: null, doc_type: 'lab_report', document_filename: 'labs_1002.pdf',
        created_at: '2026-12-01T09:00:00Z', status: 'answered',
        answer: 'It is yours; it came from Northside Lab.', answered_by_name: 'Nkem Okafor',
        answered_at: '2026-12-02T09:00:00Z',
      }),
    ])

    const [waiting, answered] = await screen.findAllByRole('article')
    expect(waiting).toHaveTextContent('About metformin')
    expect(waiting).toHaveTextContent('Waiting for your clinic')
    expect(waiting).toHaveTextContent('You wrote on 5 Dec 2026:')
    expect(screen.getByText('I take 850 mg.')).toBeInTheDocument()
    expect(answered).toHaveTextContent('About Lab report (labs_1002.pdf)')
    expect(answered).toHaveTextContent('Answered')
    expect(answered).toHaveTextContent('Nkem Okafor answered on 2 Dec 2026:')
    expect(screen.getByText('It is yours; it came from Northside Lab.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page')
  })
})
