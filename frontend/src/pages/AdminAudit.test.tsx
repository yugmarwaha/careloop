import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { PreferencesProvider } from '../preferences/PreferencesProvider'
import AdminAudit from './AdminAudit'

function event(id: number) {
  return {
    id, created_at: '2026-02-20T01:10:00+02:00', action: 'user.created', actor_name: 'Sam Lee',
    patient_name: null, patient_mrn: null, patient_id: null, user_name: 'User ' + id,
  }
}

function show(fetch: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetch)
  render(<PreferencesProvider><AdminAudit /></PreferencesProvider>)
}

it('shows only admin fields in API order, handles unknown actions, and combines filters', async () => {
  show(vi.fn().mockResolvedValue(Response.json([
    { ...event(3), action: 'user.assigned', patient_name: 'María Cruz', patient_mrn: 'SYN-7', details: 'private' },
    { ...event(2), action: 'future.action', actor_name: '<b>Actor</b>', user_name: null },
    event(1),
  ])))
  const table = await screen.findByRole('table')
  const first = within(within(table).getAllByRole('row')[1])
  expect(first.getByText('23:10')).toHaveTextContent('Feb 19, 2026')
  expect(first.getByText('María Cruz')).toHaveTextContent('SYN-7')
  expect(first.getByText('User 3')).toBeVisible()
  expect(table).not.toHaveTextContent('private')
  expect(within(table).getByText('<b>Actor</b>')).toBeVisible()
  expect(within(table).getByText('future.action')).toBeVisible()
  const search = screen.getByRole('textbox')
  for (const value of ['maria', 'syn-7', 'user 3', 'access granted']) {
    fireEvent.change(search, { target: { value } })
    expect(screen.getByRole('status')).toHaveTextContent('1 event')
    expect(table).toHaveTextContent('User 3')
  }
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'user.created' } })
  expect(screen.getByText('No matching events')).toBeVisible()
  fireEvent.click(screen.getByText('Clear filters'))
  expect(search).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('3 events')
})

it('keeps filters and rows through a failed page and retries with the last visible id', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(Array.from({ length: 51 }, (_, i) => event(51 - i))))
    .mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json([event(1)]))
  show(fetch)
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'User 1' } })
  expect(screen.queryByText('User 1')).toBeNull()
  const more = screen.getByRole('button', { name: 'Load older events' })
  more.focus()
  fireEvent.click(more)
  // The button stays in place while the page loads, so the rows above it cannot jump.
  expect(more).toBeInTheDocument()
  expect(more).toHaveAttribute('aria-disabled', 'true')
  const retry = await screen.findByText('Try again')
  expect(retry).toHaveFocus()
  fireEvent.click(retry)
  expect(await screen.findByText('User 1')).toBeVisible()
  expect(screen.getByText('User 1').closest('tr')).toHaveFocus()
  expect(screen.getByText('User 10')).toBeVisible()
  expect(screen.queryByText('User 20')).toBeNull()
  expect(screen.queryByText('Load older events')).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/audit?limit=51', '/api/audit?limit=51&before_id=2', '/api/audit?limit=51&before_id=2',
  ])
})

it('distinguishes loading, failure and an empty audit log', async () => {
  show(vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json([])))
  expect(screen.getByText('Loading events…')).toBeInTheDocument()
  fireEvent.click(await screen.findByText('Try again'))
  expect(await screen.findByText('No activity yet')).toBeVisible()
})
