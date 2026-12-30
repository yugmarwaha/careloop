import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import AdminAccess from './AdminAccess'

const staff = [
  { id: 1, role: 'admin', full_name: 'Administrator', is_active: true },
  { id: 2, role: 'clinician', full_name: 'Jo', is_active: true },
  { id: 3, role: 'nurse', full_name: 'Alex', is_active: false },
  { id: 4, role: 'patient', full_name: 'Portal account', is_active: true },
]

function patient(id: number) {
  return { id, mrn: `SYN-${id}`, full_name: 'Aleksandra Wiśniewska-Kowalczyk' }
}

function open(
  assignments: (url: string, method: string) => Response | Promise<Response>,
  patients = [patient(7), patient(8)],
  users = staff,
) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push([method, url, init?.body].filter(Boolean).join(' '))
    if (url === '/api/admin/patients') return Response.json(patients)
    if (url === '/api/admin/users') return Response.json(users)
    return assignments(url, method)
  })
  render(<AdminAccess />)
  return calls
}

const button = (name: RegExp | string) => screen.getByRole('button', { name })

it('grants only to active staff, checks the right patient and confirms removal even for inactive staff', async () => {
  const calls = open((url, method) => {
    if (method === 'POST') return Response.json({ user_id: 2 }, { status: 201 })
    if (method === 'DELETE') return new Response(null, { status: 204 })
    return Response.json(url.includes('/7/') ? [{ user_id: 3 }] : [])
  })
  const grant = await screen.findByRole('button', { name: /Grant access · Jo.*SYN-8/ })
  expect(screen.queryByText('Administrator')).toBeNull()
  expect(screen.queryByText('Portal account')).toBeNull()
  expect(screen.queryByRole('button', { name: /Grant access · Alex/ })).toBeNull()
  fireEvent.click(grant)
  fireEvent.click(grant)
  await screen.findByText(/Jo can now open/)
  expect(screen.getByRole('status')).toHaveTextContent('Jo can now open')
  expect(calls.filter(call => call.startsWith('POST'))).toEqual([
    'POST /api/admin/patients/8/assignments {"user_id":2}',
  ])
  expect(button(/Remove access · Jo.*SYN-8/)).toHaveFocus()
  expect(button(/Grant access · Jo.*SYN-7/)).toBeInTheDocument()

  const remove = button(/Remove access · Alex.*SYN-7/)
  fireEvent.click(remove)
  expect(screen.getByRole('dialog')).toHaveTextContent('SYN-7')
  expect(button('Cancel')).toHaveFocus()
  fireEvent.click(button('Cancel'))
  expect(remove).toHaveFocus()
  expect(calls.join()).not.toContain('DELETE')
  fireEvent.click(remove)
  fireEvent.click(button('Remove access'))
  await screen.findByText(/Removed Alex/)
  expect(calls).toContain('DELETE /api/admin/patients/7/assignments/3')
  expect(screen.getByRole('rowheader', { name: /SYN-7/ })).toHaveFocus()
  expect(screen.queryByRole('button', { name: /Alex/ })).toBeNull()
})

it('never grants on unknown rows and reconciles uncertain writes before retrying', async () => {
  let attempts = 0
  open((url, method) => {
    if (url.includes('/8/')) return Response.json([])
    if (method === 'POST') return Response.json({ detail: 'Already assigned' }, { status: 409 })
    attempts++
    if (attempts === 1) return Response.json({ detail: 'Unavailable' }, { status: 503 })
    return Response.json(attempts === 2 ? [] : [{ user_id: 2 }])
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
  expect(screen.queryByRole('button', { name: /Grant access.*SYN-7/ })).toBeNull()
  expect(button(/Grant access.*SYN-8/)).toBeEnabled()
  fireEvent.click(button('Try again'))
  fireEvent.click(await screen.findByRole('button', { name: /Grant access.*SYN-7/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Already assigned')
  fireEvent.click(button('Try again'))
  expect(await screen.findByRole('button', { name: /Remove access.*SYN-7/ })).toBeEnabled()
})

it('limits assignment requests to visible patients and distinguishes staff with the same name', async () => {
  const patients = Array.from({ length: 1284 }, (_, i) => patient(i + 1))
  const users = Array.from({ length: 21 }, (_, id) => ({
    id, role: 'nurse', is_active: true, full_name: '<b>Alex</b>', email: `nurse${id}@example.test`,
  }))
  const calls = open(() => Response.json([]), patients, users)
  const grid = within(await screen.findByRole('region', { name: 'Staff assignments' }))
  await waitFor(() => expect(grid.getAllByRole('rowheader')).toHaveLength(10))
  expect(calls.filter(call => call.endsWith('/assignments'))).toHaveLength(10)
  expect(grid.getAllByRole('columnheader')).toHaveLength(21)
  fireEvent.change(screen.getByRole('combobox', { name: /Staff/ }), { target: { value: '20' } })
  expect(grid.getByText('<b>Alex</b> · nurse20@example.test')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'syn-1284' } })
  expect(await grid.findByRole('button', { name: /Grant access.*SYN-1284/ })).toBeEnabled()
  expect(calls.filter(call => call.endsWith('/assignments'))).toHaveLength(11)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no result' } })
  expect(grid.getByText('No patient matches.')).toBeInTheDocument()
  expect(grid.getAllByRole('columnheader')).toHaveLength(2)
})

it('does not request assignments without patients', async () => {
  const calls = open(() => Response.json([]), [])
  await screen.findByText('No patients yet')
  expect(calls).toHaveLength(2)
})

it('does not request assignments without clinical staff', async () => {
  const calls = open(() => Response.json([]), [patient(1)], [staff[0]])
  await screen.findByText('No clinical staff yet.')
  expect(calls).toHaveLength(2)
})

it('retries an unavailable directory before showing patient controls', async () => {
  let unavailable = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/admin/users') return Response.json(staff)
    if (url === '/api/admin/patients') {
      return unavailable ? Response.json({ detail: 'Directory unavailable' }, { status: 503 })
        : Response.json([patient(5)])
    }
    return Response.json([])
  })
  render(<AdminAccess />)
  expect(screen.getByText('Loading assignments…')).toBeInTheDocument()
  await screen.findByText('Directory unavailable')
  unavailable = false
  fireEvent.click(button('Try again'))
  expect(await screen.findByRole('button', { name: /Grant access.*SYN-5/ })).toBeEnabled()
})

it('keeps a pending patient response isolated after moving to a different page', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  open(url => url.includes('/1/') ? pending : Response.json([]),
    Array.from({ length: 11 }, (_, i) => patient(i + 1)))
  const select = await screen.findByRole('combobox', { name: /Patients/ })
  expect(screen.queryByRole('button', { name: /SYN-1$/ })).toBeNull()
  fireEvent.change(select, { target: { value: '10' } })
  const grant = await screen.findByRole('button', { name: /Grant access.*SYN-11/ })
  finish(Response.json([{ user_id: 2 }]))
  await pending
  expect(grant).toHaveAccessibleName(/Grant access.*SYN-11/)
  expect(screen.queryByText('SYN-1')).toBeNull()
})
