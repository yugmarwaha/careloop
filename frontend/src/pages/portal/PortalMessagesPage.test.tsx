import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, CONCERN_MAX, type Concern } from '../../api/client'
import { routes } from '../../routes'
import { concern, fakePortal } from './portal.testing'

function openMessages(concerns: Concern[]) {
  fakePortal({ concerns })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal/messages'] })} />)
}

afterEach(() => {
  localStorage.removeItem('careloop.language')
  vi.restoreAllMocks()
})

describe('the portal Messages page', () => {
  it('pairs each concern with its status, dates and clinic response in server order', async () => {
    openMessages([
      concern({ fact_id: 1, message: 'I take 850 mg.' }, { id: 2, created_at: '2026-12-05T09:00:00Z' }),
      concern(
        { document_id: 3, message: 'This is not my document.' },
        {
          id: 1,
          fact_name: null,
          doc_type: 'lab_report',
          document_filename: 'labs_1002.pdf',
          created_at: '2026-12-01T09:00:00Z',
          status: 'answered',
          answer: 'It is yours; it came from Northside Lab.',
          answered_by_name: 'Nkem Okafor',
          answered_at: '2026-12-02T09:00:00Z',
        },
      ),
    ])

    const [waiting, answered] = await screen.findAllByRole('article')
    expect(screen.getByText('1 waiting for your clinic · 1 answered')).toBeInTheDocument()
    expect(waiting).toHaveAccessibleName('metformin')
    expect(waiting).toHaveTextContent('Waiting for your clinic')
    expect(within(waiting).getByText('You')).toBeInTheDocument()
    expect(waiting).toHaveTextContent('5 Dec 2026')
    expect(waiting).toHaveTextContent('I take 850 mg.')
    expect(answered).toHaveAccessibleName('labs_1002.pdf')
    expect(answered).toHaveTextContent('Answered')
    expect(answered).toHaveTextContent('1 Dec 2026')
    expect(answered).toHaveTextContent('This is not my document.')
    expect(answered).toHaveTextContent('Nkem Okafor')
    expect(answered).toHaveTextContent('2 Dec 2026')
    expect(answered).toHaveTextContent('It is yours; it came from Northside Lab.')
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page')
  })

  it('points to both places to start a concern even with no messages', async () => {
    openMessages([])
    await screen.findByRole('heading', { name: 'No messages yet' })
    const main = within(screen.getByRole('main'))
    expect(main.getByText('0 waiting for your clinic · 0 answered')).toBeInTheDocument()
    expect(main.getByRole('link', { name: 'My health' })).toHaveAttribute('href', '/portal/health')
    expect(main.getByRole('link', { name: 'Documents' })).toHaveAttribute('href', '/portal/documents')
    expect(main.getByText(/not medical advice/)).toBeInTheDocument()
  })

  it('localizes labels while preserving long messages, filenames and markup as text', async () => {
    localStorage.setItem('careloop.language', 'es')
    const message = 'Is this the correct report?\n'.repeat(40).slice(0, CONCERN_MAX)
    const filename = 'Northside_Clinic_comprehensive_metabolic_panel_2026-12-01_final_revised.pdf'
    openMessages([
      concern(
        { document_id: 3, message },
        {
          fact_name: null,
          document_filename: filename,
          status: 'answered',
          answer: '<b>Confirmed</b>',
          answered_by_name: 'María José de la Cruz y Fernández',
          answered_at: '2026-12-06T09:00:00Z',
        },
      ),
    ])
    const thread = await screen.findByRole('article', { name: filename })
    expect(screen.getByText('0 en espera de la clínica · 1 respondido')).toBeInTheDocument()
    expect(thread).toHaveTextContent('Respondido')
    expect(thread).toHaveTextContent('Tú')
    expect(screen.getByText(/«Hay un problema»/)).toBeVisible()
    expect(thread.textContent).toContain(message)
    expect(thread).toHaveTextContent('<b>Confirmed</b>')
    expect(thread).toHaveTextContent('María José de la Cruz y Fernández')
  })

  it('announces loading and lets the patient retry after an outage', async () => {
    let fail!: (error: Error) => void
    const pending = new Promise<Concern[]>((_, reject) => {
      fail = reject
    })
    vi.spyOn(api.portal, 'concerns').mockReturnValueOnce(pending)
    openMessages([concern({ fact_id: 1, message: 'Please check.' })])
    await screen.findByRole('heading', { level: 1, name: 'Messages' })
    expect(screen.getByRole('status', { busy: true })).toBeInTheDocument()
    fail(new Error('Unavailable'))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('article')).toHaveTextContent('Please check.')
    expect(api.portal.concerns).toHaveBeenCalledTimes(2)
  })
})
