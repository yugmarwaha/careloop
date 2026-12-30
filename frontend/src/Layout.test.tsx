import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Patient, User } from './api/client'
import { routes } from './routes'

const CLINICIAN: User = { id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: 'clinician' }

function patient(id: number, full_name: string, work: Partial<Patient> = {}): Patient {
  return {
    id, mrn: `SYN-0000${id}`, full_name, date_of_birth: null, age: null, sex: null,
    waiting_count: 0, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
    open_concern_count: 0, summary_status: 'none', ...work,
  }
}

const PATIENTS = [
  patient(7, 'Maria Lopez', { waiting_count: 2, open_conflict_count: 1, failed_document_count: 1 }),
  patient(4, 'Daniel Reyes'),
]

/** A backend with `user` signed in (or nobody), `patients` assigned (none by default, or
 * a 500 for `'fails'`), and 404 for anything else a screen asks for. */
function renderAt(path: string, user: User | null, patients: Patient[] | 'fails' = []) {
  const fetch = vi.fn(async (url: string) => {
    if (url === '/api/auth/me') {
      return user ? Response.json(user) : Response.json({ detail: 'Sign in to continue.' }, { status: 401 })
    }
    if (url === '/api/patients/7' && patients !== 'fails') return Response.json(patients.find(p => p.id === 7))
    if (url === '/api/patients/7/facts' || url === '/api/patients/7/documents') return Response.json([])
    if (url === '/api/patients') {
      return patients === 'fails' ? Response.json({ detail: 'Down' }, { status: 500 }) : Response.json(patients)
    }
    return Response.json({ detail: 'Not Found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
  return fetch
}

// The theme and language live on <html> and in storage, which outlast one render.
afterEach(() => {
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
  document.documentElement.lang = 'en'
})

describe('the app shell', () => {
  it.each(['clinician', 'nurse'] as const)('keeps the default rail width for a %s despite a saved resize', async role => {
    window.localStorage.setItem('careloop.railWidth', '220')
    renderAt('/patients', { ...CLINICIAN, role }, PATIENTS)
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const shell = nav.closest<HTMLElement>('.app-shell')!
    expect(shell.style.getPropertyValue('--rail-width-expanded')).toBe('')
    expect(window.localStorage.getItem('careloop.railWidth')).toBe('220')
  })

  it('offers one direct path to the directory when no work is pending', async () => {
    renderAt('/patients', CLINICIAN, [patient(1,'Ada West')])
    const main = within(await screen.findByRole('main'))
    fireEvent.click(await main.findByRole('link', { name: 'All patients' }))
    await screen.findByRole('link', { name: 'Ada West' })
    expect(screen.getByRole('columnheader', { name: 'Patient' }).closest('thead'))
      .not.toHaveClass('visually-hidden')
  })

  it('filters by name and MRN from the inline header and clears the search with Escape', async () => {
    renderAt('/patients?view=all', CLINICIAN, PATIENTS)
    await screen.findByText('Daniel Reyes')
    const header = within(screen.getByRole('main'))
    const heading = header.getByRole('heading', { level: 1, name: 'All patients' })
    expect(document.title).toBe('All patients – CareLoop')
    expect(heading).toBeVisible()
    const search = header.getByRole('searchbox', { name: 'Search by name or MRN' })
    fireEvent.keyDown(document.body, { key: '/' })
    expect(search).toHaveFocus()
    fireEvent.change(search, { target: { value: 'lopez' } })
    expect(screen.getByRole('rowheader')).toHaveTextContent('Maria Lopez')
    fireEvent.change(search, { target: { value: 'syn-00004' } })
    expect(screen.getByRole('rowheader')).toHaveTextContent('Daniel Reyes')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).toHaveValue('')
    expect(search).toHaveFocus()
    expect(screen.getAllByRole('rowheader')).toHaveLength(2)
  })

  it('keeps the search shortcut out of patient creation and returns focus to the header on cancel', async () => {
    renderAt('/patients?view=all', CLINICIAN, PATIENTS)
    await screen.findByText('Daniel Reyes')
    const header = within(screen.getByRole('main'))
    const create = header.getByRole('button', { name: 'Add patient' })
    fireEvent.click(create)
    const dialog = within(screen.getByRole('dialog', { name: 'Create patient' }))
    const cancel = dialog.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.keyDown(cancel, { key: '/' })
    expect(cancel).toHaveFocus()
    fireEvent.click(cancel)
    expect(create).toHaveFocus()
  })

  it('keeps saved charts available across staff views despite a legacy rail preference', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients?view=all', CLINICIAN, PATIENTS)
    fireEvent.click(await screen.findByRole('button', { name: 'Save Daniel Reyes' }))
    fireEvent.click(screen.getByRole('link', { name: 'Saved' }))
    await screen.findByRole('heading', { name: 'Saved charts' })
    expect(screen.getByRole('rowheader')).toHaveTextContent('Daniel Reyes')
    const saved = screen.getByRole('button', { name: 'Save Daniel Reyes' })
    expect(saved).toHaveAttribute('aria-pressed','true')
    fireEvent.click(saved)
    expect(screen.getByRole('status')).toHaveTextContent('No saved charts')
    expect(window.localStorage.getItem('careloop.rail')).toBe('expanded')
  })

  it('counts each patient once in Worklist and filters the existing list without refetching', async () => {
    const fetch = renderAt('/patients', CLINICIAN, [
      ...PATIENTS,
      patient(8, 'Ana Garcia', { open_concern_count: 3 }),
      patient(9, 'Joe Smith', { reading_document_count: 1 }),
    ])
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }))
    await screen.findByText('Ana Garcia')
    expect(document.title).toBe('Patient worklist – CareLoop')
    expect(screen.getAllByRole('rowheader')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: /^Concerns/ }))
    expect(screen.getByRole('rowheader')).toHaveTextContent('Ana Garcia')
    fireEvent.click(screen.getByRole('button', { name: /^Reading/ }))
    expect(screen.getByRole('rowheader')).toHaveTextContent('Joe Smith')
    fireEvent.click(nav.getByRole('link', { name: 'Patients' }))
    await screen.findByText('Daniel Reyes')
    expect(screen.getAllByRole('rowheader')).toHaveLength(4)
    expect(fetch.mock.calls.filter(([url]) => url === '/api/patients')).toHaveLength(1)
  })

  it('marks only the current admin destination in the shared rail', async () => {
    renderAt('/admin', { ...CLINICIAN, role: 'admin' })
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }))
    for (const name of ['Patient access', 'Audit log', 'Users']) {
      const link = nav.getByRole('link', { name })
      fireEvent.click(link)
      expect(await nav.findByRole('link', { name, current: 'page' })).toBe(link)
      expect(nav.getAllByRole('link', { current: 'page' })).toHaveLength(1)
    }
  })

  it('widens the rail to show the words, remembers it, and narrows it again', async () => {
    renderAt('/admin', { ...CLINICIAN, role: 'admin' })

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const toggle = screen.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ })
    expect(screen.getByRole('link', { name: 'CareLoop' })).toAppearBefore(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(rail.closest('.app-shell')).toHaveClass('app-shell--rail-expanded')
    expect(within(rail).getByRole('link', { name: 'Users' })).toBeInTheDocument()
    expect(window.localStorage.getItem('careloop.rail')).toBe('expanded')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(rail.closest('.app-shell')).not.toHaveClass('app-shell--rail-expanded')
    expect(window.localStorage.getItem('careloop.rail')).toBe('collapsed')
  })

  it('resizes the wide rail from its edge with the keys, collapsing past the minimum', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/admin', { ...CLINICIAN, role: 'admin' })

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const shell = rail.closest('.app-shell') as HTMLElement
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })
    expect(handle).toHaveAttribute('aria-orientation', 'vertical')
    expect(handle).toHaveAttribute('aria-valuenow', '248')
    expect(handle).toHaveAttribute('aria-valuemin', '180')
    expect(handle).toHaveAttribute('aria-valuemax', '360')

    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(handle).toHaveAttribute('aria-valuenow', '264')
    expect(shell.style.getPropertyValue('--rail-width-expanded')).toBe('264px')
    expect(window.localStorage.getItem('careloop.railWidth')).toBe('264')

    fireEvent.keyDown(handle, { key: 'End' })
    expect(handle).toHaveAttribute('aria-valuenow', '360')
    fireEvent.keyDown(handle, { key: 'Home' })
    expect(handle).toHaveAttribute('aria-valuenow', '180')
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(shell).not.toHaveClass('app-shell--rail-expanded')
    expect(handle).toHaveAttribute('aria-valuetext', 'Collapsed to icons')

    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(shell).toHaveClass('app-shell--rail-expanded')
    fireEvent.doubleClick(handle)
    expect(handle).toHaveAttribute('aria-valuenow', '248')
  })

  it('switches the appearance from the account panel, keeping the panel open', async () => {
    renderAt('/patients', CLINICIAN)

    fireEvent.click(await screen.findByRole('button', { name: 'Priya Nair, Clinician' }))
    const appearance = screen.getByRole('radiogroup', { name: 'Appearance' })
    const light = within(appearance).getByRole('radio', { name: 'Light' })
    const dark = within(appearance).getByRole('radio', { name: 'Dark' })
    expect(light).toBeChecked()
    fireEvent.click(dark)
    expect(dark).toBeChecked()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('careloop.theme')).toBe('dark')
    fireEvent.click(light)
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it.each(['admin', 'patient', 'clinician', 'nurse'] as const)('opens My account and restores focus for %s', async role => {
    window.localStorage.setItem('careloop.rail', 'collapsed')
    renderAt('/account', { ...CLINICIAN, role })
    await screen.findByRole('navigation')
    const header = within(screen.getByRole('banner'))
    const trigger = await header.findByRole('button', { name: /Priya Nair/ })
    const toggle = header.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ })
    expect(header.getByRole('navigation')).toAppearBefore(toggle)
    if (role === 'clinician' || role === 'nurse') expect(header.getByText('Synthetic data')).toAppearBefore(toggle)
    expect(toggle).toAppearBefore(trigger)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    for (const action of ['cancel', 'outside', 'close']) {
      fireEvent.click(trigger)
      const dialog = header.getByRole('dialog', { name: 'Account menu' })
      expect(within(dialog).getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account')
      const close = within(dialog).getByRole('button', { name: 'Close' })
      expect(close).toHaveFocus()
      if (action === 'cancel') fireEvent(dialog, new Event('cancel'))
      else fireEvent.click(action === 'outside' ? dialog : close)
      expect(trigger).toHaveFocus()
      expect(trigger).toHaveAttribute('aria-expanded', 'false')
    }
  })

  it('switches the shell to Spanish and keeps the user and the page', async () => {
    renderAt('/patients', CLINICIAN)

    await screen.findByRole('navigation')
    const header = screen.getByRole('navigation').closest('header')!
    fireEvent.click(await within(header).findByRole('button', { name: 'Priya Nair, Clinician' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'es' } })

    expect(document.documentElement.lang).toBe('es')
    expect(within(header).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
    expect(within(header).getByRole('combobox', { name: 'Idioma' })).toHaveValue('es')
    expect(window.localStorage.getItem('careloop.language')).toBe('es')
    expect(within(header).getByRole('button', { name: 'Priya Nair, Médico' })).toBeInTheDocument()
    expect(within(header).getAllByText('Priya Nair').length).toBeGreaterThan(0) // names are never translated
    const rail = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(rail).getByRole('link', { name: 'Tareas' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Saltar al contenido principal')
    expect(screen.queryByRole('button', { name: /barra lateral/i })).toBeInTheDocument()
  })
})

it('shows issue and source in the worklist and restores the directory origin in a chart', async () => {
  renderAt('/patients', CLINICIAN, [patient(7, 'Maria Lopez', {
    failed_document_count: 1, work_previews: { failed: { issue: 'Unreadable scan', source: 'Referral.pdf' } },
  })])
  await screen.findByText('Maria Lopez')
  fireEvent.click(screen.getByRole('button', { name: 'Show details for Maria Lopez' }))
  expect(screen.getByText('Unreadable scan')).toBeVisible()
  expect(screen.getByText('Referral.pdf')).toBeVisible()
  fireEvent.click(screen.getByRole('link', { name: 'Patients' }))
  await screen.findByText('All patients')
  expect(screen.queryByText('Unreadable scan')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Maria Lopez' }))
  await screen.findByRole('link', { name: 'Back to all patients' })
  expect(screen.getByRole('link', { name: 'Patients' })).toHaveAttribute('aria-current', 'page')
})

it('keeps Saved active across chart tabs and returns there from the identity header', async () => {
  renderAt('/patients?view=all', CLINICIAN, PATIENTS)
  fireEvent.click(await screen.findByRole('button', { name: 'Save Maria Lopez' }))
  fireEvent.click(screen.getByRole('link', { name: 'Saved' }))
  await screen.findByRole('heading', { name: 'Saved charts' })
  fireEvent.click(screen.getByRole('link', { name: 'Maria Lopez' }))
  await screen.findByRole('link', { name: 'Back to saved charts' })
  fireEvent.click(screen.getByRole('link', { name: /^Facts/ }))
  expect(screen.getByRole('link', { name: 'Saved' })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(screen.getByRole('link', { name: 'Back to saved charts' }))
  await screen.findByRole('heading', { name: 'Saved charts' })
  expect(await screen.findByRole('rowheader')).toHaveTextContent('Maria Lopez')
})
