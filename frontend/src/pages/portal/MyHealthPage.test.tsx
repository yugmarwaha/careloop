import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from '../../routes'
import { concern, fakePortal, portalItem, RECORD, type PortalAnswers } from './portal.testing'

function openHealth(answers: PortalAnswers = {}) {
  const sent = fakePortal(answers)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/portal/health'] })} />)
  return sent
}

const names = (region: HTMLElement) =>
  within(region).queryAllByRole('article').map((card) => within(card).getAllByRole('heading')[0].textContent)

describe('the portal My health page', () => {
  it('filters by label both ways, and back to all', async () => {
    openHealth()
    const medicines = await screen.findByRole('region', { name: 'Medicines' })

    fireEvent.click(screen.getByRole('radio', { name: 'Verified only' }))
    expect(names(medicines)).toEqual(['metformin'])
    expect(screen.getByRole('region', { name: 'Test results' })).toHaveTextContent('HbA1c: 7.9 % on 3 Jun 2026')

    fireEvent.click(screen.getByRole('radio', { name: 'Not yet verified' }))
    expect(names(medicines)).toEqual(['lisinopril'])
    expect(screen.getByRole('region', { name: 'Allergies' })).toHaveTextContent('No allergies here match the filter.')

    fireEvent.click(screen.getByRole('radio', { name: 'All' }))
    expect(names(medicines)).toEqual(['metformin', 'lisinopril'])
  })

  it('dates an open concern from the concerns list', async () => {
    openHealth({
      record: { ...RECORD, medicines: [portalItem({ open_concern: true })] },
      concerns: [concern({ fact_id: 1, message: 'hi' }, { created_at: '2026-12-04T09:00:00Z' })],
    })
    expect(await screen.findByText('You told the clinic about this on 4 Dec 2026')).toBeInTheDocument()
  })

  it('announces a sent concern and moves focus to its line', async () => {
    const sent = openHealth()
    const metformin = await screen.findByRole('article', { name: 'metformin' })

    fireEvent.click(within(metformin).getByRole('button', { name: 'Something looks wrong with metformin' }))
    fireEvent.change(within(metformin).getByRole('textbox'), { target: { value: 'I take 850 mg.' } })
    fireEvent.click(within(metformin).getByRole('button', { name: 'Send to my clinic' }))

    await waitFor(() => expect(screen.getByText('Sent to your clinic.')).toBeInTheDocument())
    expect(screen.getByText('Sent to your clinic.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(within(metformin).getByText(/You told the clinic about this on/)).toHaveFocus())
    expect(sent.find((r) => r.method === 'POST')?.body).toEqual({ fact_id: 1, message: 'I take 850 mg.' })
  })
})
