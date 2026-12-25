import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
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
  it('shows the five sections, a stopped medicine apart, and empty ones in plain words', async () => {
    openHealth()

    const medicines = await screen.findByRole('region', { name: 'Medicines' })
    expect(names(medicines)).toEqual(['metformin', 'lisinopril'])
    expect(names(screen.getByRole('region', { name: 'Stopped medicines' }))).toEqual(['aspirin'])
    expect(names(screen.getByRole('region', { name: 'Allergies' }))).toEqual(['penicillin'])
    expect(screen.getByRole('region', { name: 'Health conditions' })).toHaveTextContent(
      'No health conditions are listed in the records your clinic has.')
    expect(screen.queryByText(/^None\.?$/)).toBeNull()
    expect(screen.getByRole('link', { name: 'My health' })).toHaveAttribute('aria-current', 'page')
  })

  it('reads a test as a short history, newest first', async () => {
    openHealth()

    const tests = await screen.findByRole('region', { name: 'Test results' })
    expect(within(tests).getByRole('heading', { level: 3, name: 'HbA1c' })).toBeInTheDocument()
    expect(tests).toHaveTextContent('HbA1c: 7.2 % on 2 Oct 2026, 7.9 % on 3 Jun 2026')
    expect(names(tests)).toEqual(['hba1c', 'HbA1c'])
  })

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

  it('shows the conflict line on an item the records disagree about', async () => {
    openHealth()
    const lisinopril = await screen.findByRole('article', { name: 'lisinopril' })
    expect(lisinopril).toHaveTextContent('Your records do not agree about this. Your clinic is checking it.')
    expect(screen.getByRole('article', { name: 'metformin' })).not.toHaveTextContent('do not agree')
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

  it('prints the record with its overview and who it is for, without the rail or buttons', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    openHealth()
    await screen.findByRole('region', { name: 'Medicines' })

    fireEvent.click(screen.getByRole('button', { name: 'Print' }))
    expect(print).toHaveBeenCalledOnce()

    // jsdom applies no print media, so check the classes the print stylesheet uses.
    const onPaper = document.querySelector('.portal-print-only')
    expect(onPaper).toHaveTextContent('Daniel Reyes, born 2 Mar 1961')
    expect(onPaper).toHaveTextContent('Printed on')
    expect(onPaper).toHaveTextContent('Your records list metformin 500 mg.')
    expect(document.querySelector('.portal-toolbar')).toContainElement(screen.getByRole('button', { name: 'Print' }))
    for (const button of within(screen.getByRole('region', { name: 'Medicines' })).getAllByRole('button')) {
      expect(button.closest('.portal-item__actions')).not.toBeNull()
    }
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'portal.css'), 'utf8')
    const printRules = css.slice(css.indexOf('@media print'))
    for (const hidden of ['.app-rail', '.app-header', '.portal-toolbar', '.portal-item__actions']) {
      expect(printRules).toContain(hidden)
    }
    print.mockRestore()
  })
})
