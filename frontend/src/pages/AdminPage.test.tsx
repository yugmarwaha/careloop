import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AdminUser } from '../api/client'
import { routes } from '../routes'

const ADMIN = { id: 1, email: 'admin@clinic.example', full_name: 'Ada Admin', role: 'admin' }
const ADDED = '2026-11-20T10:00:00Z'

function user(id: number, full_name: string, role: AdminUser['role'], is_active = true): AdminUser {
  const email = `${full_name.split(' ')[0].toLowerCase()}@clinic.example`
  return { id, email, full_name, role, is_active, created_at: ADDED, patient_id: null, patient_name: null }
}

/** A fake admin backend: users and two patients, changed
 * by the requests the screen sends. Every request is recorded in `calls`. `overrides`
 * answers a request, such as `POST /api/admin/users`, in place of the fake. */
function fakeServer(overrides: Record<string, () => Response | Promise<Response>> = {}, extraUsers: AdminUser[] = []) {
  const users = [
    user(1, 'Ada Admin', 'admin'),
    user(2, 'Nkem Okafor', 'nurse'),
    user(3, 'Priya Nair', 'clinician'),
    user(4, 'Lars Berg', 'clinician', false),
    ...extraUsers,
  ]
  const patients = [
    { id: 7, mrn: 'SYN-00977', full_name: 'Amara Osei', date_of_birth: null },
    { id: 5, mrn: 'SYN-00412', full_name: 'Daniel Reyes', date_of_birth: '1968-03-02' },
  ]
  const calls: string[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (`${method} ${url}` in overrides) return overrides[`${method} ${url}`]()
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    let match: RegExpMatchArray | null
    if (url === '/api/auth/me') return Response.json(ADMIN)
    if (url === '/api/admin/users' && method === 'GET') return Response.json(users)
    if (url === '/api/admin/users' && method === 'POST') {
      if (users.some((u) => u.email === String(body.email).toLowerCase())) {
        return Response.json({ detail: `A user with the email ${body.email} already exists.` }, { status: 409 })
      }
      const patient = patients.find((p) => p.id === body.patient_id)
      if (patient && users.some((u) => u.patient_id === patient.id)) {
        return Response.json({ detail: 'This patient already has a portal account.' }, { status: 409 })
      }
      const added = { ...user(users.length + 1, String(body.full_name), body.role as AdminUser['role']),
        email: String(body.email), patient_id: patient?.id ?? null, patient_name: patient?.full_name ?? null }
      users.push(added)
      return Response.json(added, { status: 201 })
    }
    if ((match = url.match(/^\/api\/admin\/users\/(\d+)\/deactivate$/))) {
      const found = users.find((u) => u.id === Number(match![1]))!
      found.is_active = false
      return Response.json(found)
    }
    if (url === '/api/admin/patients') return Response.json(patients)
    return Response.json({ detail: 'Not Found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

function renderAdmin() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin'] })} />)
  return screen.findByRole('region', { name: 'Users' })
}

function button(name: string) {
  return screen.getByRole('button', { name })
}

function change(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function fillAccount() {
  fireEvent.click(button('Add user'))
  expect(screen.getByLabelText(/Full name/)).toHaveFocus()
  change(/Full name/, 'Daniel Reyes')
  change(/Email/, 'syn-00412@patient.example')
  change(/Initial password/, 'correct horse battery')
}

describe('users', () => {
  it('searches by name, role, email or linked patient and shows the selected account safely', async () => {
    const name = 'Aleksandra Wiśniewska-Kowalczyk <b>Jr</b>'
    const email = 'bartholomew.fitzgerald@northwind-industries-holdings.example.com'
    const { calls } = fakeServer({}, [
      { ...user(5, name, 'patient'), email, patient_id: 5, patient_name: 'Daniel Reyes' },
    ])
    const list = await renderAdmin()
    const detail = screen.getByRole('region', { name: 'Account details' })
    expect(detail).toHaveTextContent('Your account')
    expect(within(detail).queryByRole('button')).toBeNull()
    change(/Search users/, 'CLINICIAN')
    expect(within(list).getAllByRole('button')).toHaveLength(2)
    // At phone width the panels stack and selection moves to the account.
    Object.defineProperty(list.parentElement, 'clientWidth', { value: 320 })
    fireEvent.click(within(list).getByRole('button', { name: /Lars Berg/ }))
    expect(detail).toHaveFocus()
    expect(detail).toHaveTextContent('Deactivated')
    expect(within(detail).queryByRole('button')).toBeNull()
    for (const query of ['wisniewska', 'northwind', 'Daniel Reyes']) {
      change(/Search users/, query)
      expect(within(list).getByRole('button', { pressed: true })).toHaveTextContent(name)
      expect(detail).toHaveTextContent(email)
      expect(detail).toHaveTextContent('Linked to Daniel Reyes')
      expect(detail.querySelector('b')).toBeNull()
    }
    change(/Search users/, 'no one')
    expect(list).toHaveTextContent('No matching users')
    fireEvent.click(button('Clear search'))
    expect(screen.getByRole('searchbox')).toHaveFocus()
    expect(within(list).getAllByRole('button')).toHaveLength(5)
    expect(calls.filter((call) => !call.includes('/auth/'))).toEqual(['GET /api/admin/users'])
  })

  it('retries a failed directory load and handles an empty directory', async () => {
    let failed = false
    fakeServer({ 'GET /api/admin/users': () => {
      if (failed) return Response.json([])
      failed = true
      return Response.json({ detail: 'Try later' }, { status: 403 })
    } })
    renderAdmin()
    expect(await screen.findByRole('alert')).toHaveTextContent('Try later')
    expect(button('Add user')).toBeDisabled()
    fireEvent.click(button('Try again'))
    expect(await screen.findByText('No users yet')).toBeInTheDocument()
    expect(button('Add user')).toBeEnabled()
  })

  it('focuses invalid fields, keeps entered values after a refusal and omits a stale patient id', async () => {
    const { calls, fetchMock } = fakeServer()
    await renderAdmin()
    fireEvent.click(button('Add user'))
    fireEvent.click(button('Create user'))
    expect(screen.getByLabelText(/Full name/)).toHaveFocus()
    change(/Full name/, 'Priya Nair')
    change(/Email/, 'invalid')
    fireEvent.click(button('Create user'))
    expect(screen.getByLabelText(/Email/)).toHaveFocus()
    change(/Email/, 'Priya@clinic.example')
    change(/Role/, 'patient')
    await screen.findByRole('option', { name: /Amara Osei/ })
    change(/^Patient \(/, '7')
    change(/Role/, 'clinician')
    change(/Initial password/, 'short')
    fireEvent.click(button('Create user'))
    expect(screen.getByLabelText(/Initial password/)).toHaveFocus()
    expect(calls).not.toContain('POST /api/admin/users')
    change(/Initial password/, 'correct horse battery')
    fireEvent.click(button('Create user'))
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
    expect(screen.getByLabelText(/Full name/)).toHaveValue('Priya Nair')
    change(/Email/, 'other@clinic.example')
    fireEvent.click(button('Create user'))
    expect(await screen.findByText(/User created/)).toHaveAttribute('role', 'status')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users', expect.objectContaining({
      body: JSON.stringify({ email: 'other@clinic.example', full_name: 'Priya Nair', role: 'clinician',
        password: 'correct horse battery' }),
    }))
    await waitFor(() => expect(button('Add user')).toHaveFocus())
  })

  it('retries the patient picker and sends only the chosen patient, even with a filtered list', async () => {
    const overrides = { 'GET /api/admin/patients': () => Response.json({ detail: 'Unavailable' }, { status: 403 }) }
    const { fetchMock, calls } = fakeServer(overrides)
    const list = await renderAdmin()
    change(/Search users/, 'Nkem')
    fillAccount()
    change(/Role/, 'patient')
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    overrides['GET /api/admin/patients'] = () => Response.json([
      { id: 7, mrn: 'SYN-00977', full_name: 'Daniel Reyes', date_of_birth: null },
      { id: 5, mrn: 'SYN-00412', full_name: 'Daniel Reyes', date_of_birth: '1968-03-02' },
    ])
    fireEvent.click(button('Try again'))
    await screen.findByRole('option', { name: 'Daniel Reyes · SYN-00412 · born 2 Mar 1968' })
    expect(screen.getByRole('option', { name: 'Daniel Reyes · SYN-00977' })).toBeInTheDocument()
    fireEvent.click(button('Create user'))
    expect(screen.getByLabelText(/^Patient \(/)).toHaveFocus()
    expect(calls).not.toContain('POST /api/admin/users')
    change(/^Patient \(/, '5')
    fireEvent.click(button('Create user'))
    await within(list).findByText('syn-00412@patient.example')
    expect(within(list).getByRole('button', { pressed: true })).toHaveTextContent('Daniel Reyes')
    expect(screen.getByText('Linked to Daniel Reyes')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users', expect.objectContaining({
      body: JSON.stringify({ email: 'syn-00412@patient.example', full_name: 'Daniel Reyes', role: 'patient',
        password: 'correct horse battery', patient_id: 5 }),
    }))
  })

  it('preserves the form when the server refuses a second portal account for a patient', async () => {
    fakeServer({}, [{ ...user(5, 'Existing account', 'patient'), patient_id: 5, patient_name: 'Daniel Reyes' }])
    await renderAdmin()
    fillAccount()
    change(/Role/, 'patient')
    await screen.findByRole('option', { name: /SYN-00412/ })
    change(/^Patient \(/, '5')
    fireEvent.click(button('Create user'))
    expect(await screen.findByRole('alert')).toHaveTextContent('This patient already has a portal account.')
    expect(screen.getByLabelText(/^Patient \(/)).toHaveValue('5')
    expect(screen.getByLabelText(/Email/)).toHaveValue('syn-00412@patient.example')
    expect(button('Create user')).toBeEnabled()
  })

  it('blocks repeated submissions and reads autofilled values on submit', async () => {
    let finish!: (response: Response) => void
    const request = new Promise<Response>((resolve) => { finish = resolve })
    const { calls } = fakeServer({ 'POST /api/admin/users': () => request })
    await renderAdmin()
    fillAccount()
    fireEvent.click(button('Cancel'))
    await waitFor(() => expect(button('Add user')).toHaveFocus())
    fireEvent.click(button('Add user'))
    const form = screen.getByRole('form')
    for (const [field, value] of Object.entries({
      full_name: 'J', email: 'j@example.org', password: 'correct horse battery',
    })) {
      const input = form.querySelector<HTMLInputElement>(`[name="${field}"]`)!
      expect(input.value).toBe('')
      input.value = value
    }
    fireEvent.submit(form)
    expect(button('Creating…')).toBeDisabled()
    fireEvent.submit(form)
    expect(calls.filter((call) => call === 'POST /api/admin/users')).toHaveLength(1)
    finish(Response.json(user(5, 'J', 'nurse')))
    await screen.findByText('User created · J')
  })

  it('requires confirmation on each attempt, then announces deactivation and restores focus', async () => {
    let failed = false
    const endpoint = 'POST /api/admin/users/2/deactivate'
    const { calls } = fakeServer({ [endpoint]: () => {
      if (failed) return Response.json(user(2, 'Nkem Okafor', 'nurse', false))
      failed = true
      return Response.json({ detail: 'Refused' }, { status: 409 })
    } })
    const list = await renderAdmin()
    fireEvent.click(within(list).getByRole('button', { name: /Nkem Okafor/ }))
    fireEvent.click(button('Deactivate Nkem Okafor'))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Nkem Okafor?' })
    expect(dialog).toHaveAccessibleDescription(/nkem@clinic.example.*signs them out immediately/)
    expect(button('Cancel')).toHaveFocus()
    fireEvent.click(button('Cancel'))
    expect(calls).not.toContain(endpoint)
    fireEvent.click(button('Deactivate Nkem Okafor'))
    fireEvent.click(button('Deactivate'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Refused')
    await waitFor(() => expect(button('Deactivate Nkem Okafor')).toHaveFocus())
    fireEvent.click(button('Deactivate Nkem Okafor'))
    fireEvent.click(button('Deactivate'))
    expect(await screen.findByText('Deactivated and signed out · Nkem Okafor')).toHaveAttribute('role', 'status')
    expect(calls.filter((call) => call === endpoint)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Deactivate/ })).toBeNull()
    await waitFor(() => expect(button('Add user')).toHaveFocus())
  })
})
