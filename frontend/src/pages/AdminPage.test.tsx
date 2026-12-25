import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AdminUser, AuditEvent, StaffAccess } from '../api/client'
import { routes } from '../routes'

const ADMIN = { id: 1, email: 'admin@clinic.example', full_name: 'Ada Admin', role: 'admin' }
const ADDED = '2026-11-20T10:00:00Z'

function user(id: number, full_name: string, role: AdminUser['role'], is_active = true): AdminUser {
  const email = `${full_name.split(' ')[0].toLowerCase()}@clinic.example`
  return { id, email, full_name, role, is_active, created_at: ADDED, patient_id: null, patient_name: null }
}

/** A fake admin backend: users, two patients, assignments and the audit log, changed
 * by the requests the screen sends. Every request is recorded in `calls`. `overrides`
 * answers a request, such as `POST /api/admin/users`, in place of the fake. */
function fakeServer(overrides: Record<string, () => Response> = {}, extraUsers: AdminUser[] = []) {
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
  const access = new Map<number, StaffAccess[]>([
    [5, [{ user_id: 2, full_name: 'Nkem Okafor', role: 'nurse', is_active: true, since: '2026-09-10T15:00:00Z' }]],
    [7, []],
  ])
  const audit: AuditEvent[] = [
    { id: 1, created_at: '2026-11-28T16:05:00Z', actor_name: 'Priya Nair', action: 'conflict.resolved',
      patient_id: 5, patient_name: 'Daniel Reyes', patient_mrn: 'SYN-00412', user_name: null },
  ]
  const calls: string[] = []
  const record = (action: string, patient: { id: number; full_name: string } | null, userName: string) =>
    audit.unshift({ id: audit.length + 1, created_at: '2026-11-28T17:00:00Z', actor_name: 'Ada Admin',
      action, patient_id: patient?.id ?? null, patient_name: patient?.full_name ?? null,
      patient_mrn: null, user_name: userName })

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
      record('user.created', null, added.full_name)
      return Response.json(added, { status: 201 })
    }
    if ((match = url.match(/^\/api\/admin\/users\/(\d+)\/deactivate$/))) {
      const found = users.find((u) => u.id === Number(match![1]))!
      found.is_active = false
      record('user.deactivated', null, found.full_name)
      return Response.json(found)
    }
    if (url === '/api/admin/patients') return Response.json(patients)
    if ((match = url.match(/^\/api\/admin\/patients\/(\d+)\/assignments$/))) {
      const patient = patients.find((p) => p.id === Number(match![1]))!
      const rows = access.get(patient.id)!
      if (method === 'GET') return Response.json(rows)
      const staff = users.find((u) => u.id === body.user_id)!
      const row = { user_id: staff.id, full_name: staff.full_name, role: staff.role,
        is_active: staff.is_active, since: '2026-11-28T17:00:00Z' }
      rows.push(row)
      record('user.assigned', patient, staff.full_name)
      return Response.json(row, { status: 201 })
    }
    if ((match = url.match(/^\/api\/admin\/patients\/(\d+)\/assignments\/(\d+)$/))) {
      const patient = patients.find((p) => p.id === Number(match![1]))!
      const removed = users.find((u) => u.id === Number(match![2]))!
      access.set(patient.id, access.get(patient.id)!.filter((r) => r.user_id !== removed.id))
      record('user.unassigned', patient, removed.full_name)
      return new Response(null, { status: 204 })
    }
    if (url.startsWith('/api/audit')) return Response.json(audit)
    return Response.json({ detail: 'Not Found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

async function renderAdmin() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin'] })} />)
  return screen.findByRole('region', { name: 'Users' })
}

function rowOf(table: HTMLElement, name: string): HTMLElement {
  return within(table).getByText(name).closest('tr')!
}

/** The confirm dialog that asks before a destructive action. It is portaled to
 * `<body>`, so it is found on the whole screen, not inside a card. */
function dialogNamed(name: string): HTMLElement {
  return screen.getByRole('dialog', { name })
}

describe('users', () => {
  it('lists every user with role and status in words', async () => {
    fakeServer()
    const users = await renderAdmin()

    const berg = await within(users).findByText('Lars Berg')
    expect(within(berg.closest('tr')!).getByText('Deactivated')).toBeInTheDocument()
    expect(within(rowOf(users, 'Priya Nair')).getByText('Clinician')).toBeInTheDocument()
    expect(within(rowOf(users, 'Priya Nair')).getByText('Active')).toBeInTheDocument()
  })

  it('says why when the users cannot be loaded', async () => {
    fakeServer({
      'GET /api/admin/users': () =>
        Response.json({ detail: 'The database is not answering.' }, { status: 503 }),
    })
    await renderAdmin()

    // At the top of the page: the patient-access card needs the same list.
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')
  })

  it('adds a user from the form and lists them', async () => {
    const { fetchMock } = fakeServer()
    const users = await renderAdmin()
    await within(users).findByText('Nkem Okafor')

    fireEvent.click(screen.getByRole('button', { name: 'Add user' }))
    const form = screen.getByRole('form', { name: 'Add a user' })
    fireEvent.change(within(form).getByLabelText(/Full name/), { target: { value: 'Tom Lee' } })
    fireEvent.change(within(form).getByLabelText(/Email/), { target: { value: 'tlee@clinic.example' } })
    fireEvent.change(within(form).getByLabelText(/Role/), { target: { value: 'nurse' } })
    fireEvent.change(within(form).getByLabelText(/Initial password/), { target: { value: 'correct horse battery' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Add user' }))

    expect(await within(users).findByText('Tom Lee')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'tlee@clinic.example', full_name: 'Tom Lee', role: 'nurse',
        password: 'correct horse battery' }),
    })
    expect(screen.queryByRole('form', { name: 'Add a user' })).not.toBeInTheDocument()
  })

  it('opens the form with focus on Full name, and Cancel gives focus back to Add user', async () => {
    fakeServer()
    const users = await renderAdmin()
    await within(users).findByText('Nkem Okafor')

    fireEvent.click(screen.getByRole('button', { name: 'Add user' }))
    const form = within(users).getByRole('form', { name: 'Add a user' })
    expect(within(form).getByLabelText(/Full name/)).toHaveFocus()
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add a user' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add user' })).toHaveFocus())
  })

  it("shows the server's reason when a user cannot be added", async () => {
    fakeServer()
    await renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Add user' }))
    const form = screen.getByRole('form', { name: 'Add a user' })
    fireEvent.change(within(form).getByLabelText(/Full name/), { target: { value: 'Priya Nair' } })
    fireEvent.change(within(form).getByLabelText(/Email/), { target: { value: 'priya@clinic.example' } })
    fireEvent.change(within(form).getByLabelText(/Initial password/), { target: { value: 'correct horse battery' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Add user' }))

    expect(await within(form).findByRole('alert')).toHaveTextContent('already exists')
  })

  it('deactivates a user after the admin confirms', async () => {
    const { calls } = fakeServer()
    const users = await renderAdmin()

    fireEvent.click(
      within(rowOf(users, await waitForText(users, 'Nkem Okafor'))).getByRole('button', {
        name: 'Deactivate Nkem Okafor',
      }),
    )
    const dialog = dialogNamed('Deactivate Nkem Okafor?')
    expect(dialog).toHaveAccessibleDescription('They are signed out at once and can no longer sign in.')
    expect(calls.some((call) => call.includes('deactivate'))).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))

    await waitFor(() =>
      expect(within(rowOf(users, 'Nkem Okafor')).getByText('Deactivated')).toBeInTheDocument(),
    )
    expect(calls).toContain('POST /api/admin/users/2/deactivate')
    expect(within(rowOf(users, 'Nkem Okafor')).queryByRole('button')).not.toBeInTheDocument()
    // The button pressed is gone: the change is announced and focus waits on Add user.
    expect(screen.getByText('Nkem Okafor is deactivated and signed out.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add user' })).toHaveFocus())
  })

  it('changes nothing when the admin cancels, and returns focus to Deactivate', async () => {
    const { calls } = fakeServer()
    const users = await renderAdmin()

    const deactivate = within(rowOf(users, await waitForText(users, 'Nkem Okafor'))).getByRole(
      'button',
      { name: 'Deactivate Nkem Okafor' },
    )
    deactivate.focus()
    fireEvent.click(deactivate)
    fireEvent.click(within(dialogNamed('Deactivate Nkem Okafor?')).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.some((call) => call.includes('deactivate'))).toBe(false)
    expect(within(rowOf(users, 'Nkem Okafor')).getByText('Active')).toBeInTheDocument()
    expect(deactivate).toHaveFocus()
  })

  it('offers no Deactivate for the admin themself', async () => {
    fakeServer()
    const users = await renderAdmin()

    expect(within(rowOf(users, await waitForText(users, 'Ada Admin'))).queryByRole('button')).toBeNull()
  })
})

describe('patient access', () => {
  async function choosePatient(name: string) {
    const card = await screen.findByRole('region', { name: 'Patient access' })
    const picker = within(card).getByLabelText('Patient')
    // An option names the patient and their MRN. A function matches by the name in
    // it; a RegExp built from `name` is a non-literal pattern that SAST flags.
    const option = { name: (label: string) => label.includes(name) }
    await within(picker).findByRole('option', option)
    fireEvent.change(picker, {
      target: { value: within(picker).getByRole('option', option).getAttribute('value') },
    })
    return card
  }

  it("shows the chosen patient's staff and since when, by name and MRN only", async () => {
    fakeServer()
    await renderAdmin()

    const card = await choosePatient('Daniel Reyes')

    const row = (await within(card).findByRole('cell', { name: 'Nkem Okafor (nurse)' })).closest('tr')!
    expect(within(row).getByText('10 Sep 2026')).toBeInTheDocument()
    expect(within(card).getByRole('option', { name: 'Daniel Reyes · SYN-00412' })).toBeInTheDocument()
  })

  it('makes a portal account for a patient picked by name, MRN and birth date', async () => {
    const { fetchMock } = fakeServer()
    const users = await renderAdmin()
    await within(users).findByText('Nkem Okafor')

    fireEvent.click(screen.getByRole('button', { name: 'Add user' }))
    const form = screen.getByRole('form', { name: 'Add a user' })
    fireEvent.change(within(form).getByLabelText(/Full name/), { target: { value: 'Daniel Reyes' } })
    fireEvent.change(within(form).getByLabelText(/Email/), { target: { value: 'syn-00412@patient.example' } })
    fireEvent.change(within(form).getByLabelText(/Role/), { target: { value: 'patient' } })
    fireEvent.change(within(form).getByLabelText(/Initial password/), { target: { value: 'correct horse battery' } })

    // A Patient account needs its patient before anything is sent: the picker is
    // required, so the browser stops the form, as it does for the other fields.
    const picker = within(form).getByLabelText(/^Patient/)
    expect(picker).toBeRequired()
    fireEvent.click(within(form).getByRole('button', { name: 'Add user' }))
    expect(fetchMock).not.toHaveBeenCalledWith('/api/admin/users', expect.objectContaining({ method: 'POST' }))

    await within(picker).findByRole('option', { name: 'Daniel Reyes · SYN-00412 · born 2 Mar 1968' })
    expect(within(picker).getByRole('option', { name: 'Amara Osei · SYN-00977' })).toBeInTheDocument()
    fireEvent.change(picker, { target: { value: '5' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Add user' }))

    await within(users).findByText('syn-00412@patient.example')
    const row = rowOf(users, 'syn-00412@patient.example')
    expect(row).toHaveTextContent('Patient of Daniel Reyes')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users', expect.objectContaining({
      body: JSON.stringify({ email: 'syn-00412@patient.example', full_name: 'Daniel Reyes', role: 'patient',
        password: 'correct horse battery', patient_id: 5 }),
    }))
  })

  it('says when the patient already has a portal account', async () => {
    fakeServer({}, [{ ...user(9, 'Daniel Reyes', 'patient'), patient_id: 5, patient_name: 'Daniel Reyes' }])
    await renderAdmin()

    fireEvent.click(await screen.findByRole('button', { name: 'Add user' }))
    const form = screen.getByRole('form', { name: 'Add a user' })
    fireEvent.change(within(form).getByLabelText(/Full name/), { target: { value: 'Daniel R.' } })
    fireEvent.change(within(form).getByLabelText(/Email/), { target: { value: 'dreyes@patient.example' } })
    fireEvent.change(within(form).getByLabelText(/Role/), { target: { value: 'patient' } })
    fireEvent.change(within(form).getByLabelText(/Initial password/), { target: { value: 'correct horse battery' } })
    const picker = within(form).getByLabelText(/^Patient/)
    await within(picker).findByRole('option', { name: /Daniel Reyes/ })
    fireEvent.change(picker, { target: { value: '5' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Add user' }))

    expect(await within(form).findByRole('alert')).toHaveTextContent('This patient already has a portal account.')
  })

  it('never offers a portal account for patient access', async () => {
    fakeServer({}, [{ ...user(9, 'Daniel Reyes', 'patient'), patient_id: 5, patient_name: 'Daniel Reyes' }])
    await renderAdmin()

    const card = await choosePatient('Daniel Reyes')
    await within(card).findByRole('cell', { name: 'Nkem Okafor (nurse)' })
    const offered = within(within(card).getByLabelText('Add staff')).getAllByRole('option').map((o) => o.textContent)
    expect(offered).toEqual(['Choose a user', 'Priya Nair (clinician)'])
  })

  it('offers only active nurses and clinicians without access', async () => {
    fakeServer()
    await renderAdmin()

    const card = await choosePatient('Daniel Reyes')
    await within(card).findByRole('cell', { name: 'Nkem Okafor (nurse)' })

    const add = within(card).getByLabelText('Add staff')
    const offered = within(add).getAllByRole('option').map((option) => option.textContent)
    expect(offered).toEqual(['Choose a user', 'Priya Nair (clinician)'])
  })

  it('grants access and lists the new staff member', async () => {
    const { calls } = fakeServer()
    await renderAdmin()

    const card = await choosePatient('Amara Osei')
    await within(card).findByText(/No staff/)
    fireEvent.change(within(card).getByLabelText('Add staff'), { target: { value: '3' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Grant access' }))

    expect(await within(card).findByRole('cell', { name: 'Priya Nair (clinician)' })).toBeInTheDocument()
    expect(calls).toContain('POST /api/admin/patients/7/assignments')
    expect(within(card).getByText('Priya Nair can now open Amara Osei.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(within(card).getByLabelText('Add staff')).toHaveFocus())
  })

  it("shows the server's reason when access cannot be granted, and lists nobody new", async () => {
    fakeServer({
      'POST /api/admin/patients/7/assignments': () =>
        Response.json({ detail: 'Priya Nair already has access to this patient.' }, { status: 409 }),
    })
    await renderAdmin()

    const card = await choosePatient('Amara Osei')
    await within(card).findByText(/No staff/)
    fireEvent.change(within(card).getByLabelText('Add staff'), { target: { value: '3' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Grant access' }))

    expect(await within(card).findByRole('alert')).toHaveTextContent('already has access')
    expect(within(card).queryByRole('cell', { name: 'Priya Nair (clinician)' })).toBeNull()
  })

  it('asks first, and removes access once the admin confirms', async () => {
    const { calls } = fakeServer()
    await renderAdmin()

    const card = await choosePatient('Daniel Reyes')
    fireEvent.click(await within(card).findByRole('button', { name: 'Remove Nkem Okafor' }))
    const dialog = dialogNamed('Remove access?')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription(/Nkem Okafor will no longer be able to open Daniel Reyes/)
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(calls.filter((call) => call.startsWith('DELETE'))).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove access' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() =>
      expect(within(card).queryByRole('cell', { name: 'Nkem Okafor (nurse)' })).toBeNull(),
    )
    expect(calls.filter((call) => call.startsWith('DELETE'))).toEqual([
      'DELETE /api/admin/patients/5/assignments/2',
    ])
    expect(within(card).getByText('Nkem Okafor can no longer open Daniel Reyes.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(within(card).getByLabelText('Add staff')).toHaveFocus())
  })

  it('keeps access when the admin cancels, and returns focus to Remove', async () => {
    const { calls } = fakeServer()
    await renderAdmin()

    const card = await choosePatient('Daniel Reyes')
    const remove = await within(card).findByRole('button', { name: 'Remove Nkem Okafor' })
    remove.focus()
    fireEvent.click(remove)
    fireEvent.keyDown(dialogNamed('Remove access?'), { key: 'Escape' })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false)
    expect(within(card).getByRole('cell', { name: 'Nkem Okafor (nurse)' })).toBeInTheDocument()
    expect(remove).toHaveFocus()

    // Cancel does the same as Escape.
    fireEvent.click(remove)
    fireEvent.click(within(dialogNamed('Remove access?')).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false)
    expect(remove).toHaveFocus()
  })
})

describe('recent audit events', () => {
  it('lists who did what, for which patient, and adds new ones after a change', async () => {
    fakeServer()
    const users = await renderAdmin()
    const card = screen.getByRole('region', { name: 'Recent audit events' })

    const resolved = (await within(card).findByRole('cell', { name: 'Resolved a conflict' })).closest('tr')!
    expect(within(card).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Time', 'Actor', 'Action', 'Patient',
    ])
    expect(within(resolved).getByRole('cell', { name: 'Priya Nair' })).toBeInTheDocument()
    expect(within(resolved).getByRole('cell', { name: 'Daniel Reyes' })).toBeInTheDocument()

    fireEvent.click(
      within(rowOf(users, await waitForText(users, 'Nkem Okafor'))).getByRole('button', {
        name: 'Deactivate Nkem Okafor',
      }),
    )
    fireEvent.click(within(dialogNamed('Deactivate Nkem Okafor?')).getByRole('button', { name: 'Deactivate' }))
    const deactivated = (await within(card).findByRole('cell', { name: 'Deactivated Nkem Okafor' })).closest('tr')!
    expect(within(deactivated).getByRole('cell', { name: 'Ada Admin' })).toBeInTheDocument()
    // No patient: the cell says so to a screen reader rather than being empty.
    expect(within(deactivated).getByRole('cell', { name: 'None' })).toBeInTheDocument()
  })

  it('names the user each access change was for', async () => {
    fakeServer({
      'GET /api/audit?limit=10': () => Response.json([
        { id: 4, created_at: '2026-11-28T17:03:00Z', actor_name: 'Ada Admin', action: 'user.unassigned',
          patient_id: 5, patient_name: 'Daniel Reyes', patient_mrn: 'SYN-00412', user_name: 'Nkem Okafor' },
        { id: 3, created_at: '2026-11-28T17:02:00Z', actor_name: 'Ada Admin', action: 'user.assigned',
          patient_id: 5, patient_name: 'Daniel Reyes', patient_mrn: 'SYN-00412', user_name: 'Priya Nair' },
        { id: 2, created_at: '2026-11-28T17:01:00Z', actor_name: 'Ada Admin', action: 'user.created',
          patient_id: null, patient_name: null, patient_mrn: null, user_name: 'Lars Berg' },
        { id: 1, created_at: '2026-11-28T17:00:00Z', actor_name: 'Ada Admin', action: 'user.assigned',
          patient_id: 5, patient_name: 'Daniel Reyes', patient_mrn: 'SYN-00412', user_name: null },
      ]),
    })
    await renderAdmin()
    const card = screen.getByRole('region', { name: 'Recent audit events' })

    await within(card).findByRole('cell', { name: "Removed Nkem Okafor's access" })
    expect(within(card).getByRole('cell', { name: 'Gave Priya Nair access' })).toBeInTheDocument()
    expect(within(card).getByRole('cell', { name: 'Added Lars Berg as a user' })).toBeInTheDocument()
    // An entry without a name, as from an older server, keeps the general words.
    expect(within(card).getByRole('cell', { name: 'Gave a user access' })).toBeInTheDocument()
  })
})

async function waitForText(container: HTMLElement, text: string): Promise<string> {
  await within(container).findByText(text)
  return text
}
