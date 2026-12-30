import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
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
  afterEach(() => localStorage.removeItem('careloop.language'))

  it('keeps the category selected and updates every count as the verification filter changes', async () => {
    openHealth()
    const medicines = await screen.findByRole('region', { name: 'Medicines' })

    expect(screen.getByRole('button', { name: 'Medicines 2', pressed: true })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Allergies' })).toBeNull()
    expect(within(screen.getByRole('group', { name: 'Categories' })).getAllByRole('button')).toHaveLength(5)
    fireEvent.click(screen.getByRole('radio', { name: 'Verified only' }))
    expect(names(medicines)).toEqual(['metformin'])
    fireEvent.click(screen.getByRole('button', { name: 'Test results 1' }))
    expect(screen.getByRole('region', { name: 'Test results' })).toHaveTextContent('HbA1c: 7.9 % on 3 Jun 2026')

    fireEvent.click(screen.getByRole('radio', { name: 'Not yet verified' }))
    expect(screen.getByRole('button', { name: 'Test results 1', pressed: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Medicines 1' }))
    expect(names(medicines)).toEqual(['lisinopril'])
    fireEvent.click(screen.getByRole('button', { name: 'Allergies 0' }))
    expect(screen.getByRole('region', { name: 'Allergies' })).toHaveTextContent('No allergies here match the filter.')

    fireEvent.click(screen.getByRole('radio', { name: 'All' }))
    expect(screen.getByRole('button', { name: 'Allergies 1', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Allergies' })).toHaveTextContent('penicillin')
    fireEvent.click(screen.getByRole('button', { name: 'Medicines 2' }))
    expect(names(medicines)).toEqual(['metformin', 'lisinopril'])
  })

  it('keeps each test history newest first and shows verified cards first without exposing hidden amounts', async () => {
    const [recent, older] = RECORD.test_results[0].results
    openHealth({ record: { ...RECORD, test_results: [{
      name: 'HbA1c', results: [{ ...recent, amount_hidden: true }, older],
    }] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Test results 2' }))
    const results = screen.getByRole('region', { name: 'Test results' })
    expect(results).toHaveTextContent('amount on the original on 2 Oct 2026, 7.9 % on 3 Jun 2026')
    expect(names(results)).toEqual(['HbA1c', 'hba1c'])
    expect(results).not.toHaveTextContent('7.2')
    expect(within(results).getByRole('link', { name: /Lab report/ })).toHaveAttribute('href', '/api/portal/documents/2/file#page=2')
  })

  it('identifies repeated results by date through review and submits the chosen fact', async () => {
    const [recent, older] = RECORD.test_results[0].results
    const sent = openHealth({ record: { ...RECORD, test_results: [{
      name: 'HbA1c', results: [{ ...recent, name: 'HbA1c', amount_hidden: true }, older],
    }] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Test results 2' }))
    expect(screen.getByRole('button', { name: /wrong with HbA1c · 3 Jun 2026/ })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /wrong with HbA1c · 2 Oct 2026/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('HbA1c · 2 Oct 2026')
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Please check this date.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review message' }))
    expect(dialog).toHaveTextContent('HbA1c · 2 Oct 2026')
    expect(dialog).not.toHaveTextContent('7.2')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(sent.find(request => request.method === 'POST')?.body)
      .toEqual({ fact_id: recent.fact_id, message: 'Please check this date.' })
  })

  it('translates the controls and preserves the record text', async () => {
    localStorage.setItem('careloop.language', 'es')
    openHealth()
    const medicines = await screen.findByRole('region', { name: 'Medicamentos' })
    expect(medicines).toHaveTextContent('Metformin 500 mg twice daily')
    expect(medicines).toHaveTextContent('Tus documentos no coinciden')
    fireEvent.click(screen.getByRole('button', { name: 'Enfermedades 0' }))
    expect(screen.getByRole('region', { name: 'Enfermedades' })).toHaveTextContent('No hay enfermedades')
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
    fireEvent.change(screen.getByRole('textbox', { name: /Message to your clinic/ }), { target: { value: 'I take 850 mg.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review message' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => expect(screen.getByText('Sent to your clinic.')).toBeInTheDocument())
    expect(screen.getByText('Sent to your clinic.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(within(metformin).getByText(/You told the clinic about this on/)).toHaveFocus())
    fireEvent.click(screen.getByRole('radio', { name: 'Not yet verified' }))
    fireEvent.click(screen.getByRole('radio', { name: 'All' }))
    expect(screen.getByRole('article', { name: 'metformin' })).toHaveTextContent('You told the clinic about this')
    expect(sent.find((r) => r.method === 'POST')?.body).toEqual({ fact_id: 1, message: 'I take 850 mg.' })
  })
})
