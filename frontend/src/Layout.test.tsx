import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Patient, User } from './api/client'
import { routes } from './routes'

const CLINICIAN: User = { id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: 'clinician' }
const ADMIN: User = { id: 3, email: 'admin@clinic.example', full_name: 'Ada Admin', role: 'admin' }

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
  it('gives a clinician the Patients rail link, marked current on the patient list', async () => {
    renderAt('/patients', CLINICIAN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const patients = within(rail).getByRole('link', { name: 'Patients' })
    expect(patients).toHaveAttribute('href', '/patients')
    expect(patients).toHaveAttribute('aria-current', 'page')
    // Patients, then every role's own Account page.
    expect(within(rail).getAllByRole('link').map((link) => link.querySelector('.app-rail__label')!.textContent))
      .toEqual(['Patients', 'Account'])
    expect(within(rail).getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/account')
  })

  it('gives an admin the Users and access rail link instead', async () => {
    renderAt('/admin', ADMIN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(rail).getByRole('link', { name: 'Users and access' })).toHaveAttribute('aria-current', 'page')
    expect(within(rail).queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument()
  })

  it('starts with the rail as icons, each link still named by its words', async () => {
    renderAt('/patients', CLINICIAN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const toggle = screen.getByRole('button', { name: 'Sidebar' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', rail.id)
    expect(rail.closest('.app-shell')).not.toHaveClass('app-shell--rail-expanded')
    // The words are in the link (hidden visually while collapsed); the tip is not read.
    expect(within(rail).getByRole('link', { name: 'Patients' })).toHaveTextContent('Patients')
  })

  it('widens the rail to show the words, remembers it, and narrows it again', async () => {
    renderAt('/patients', CLINICIAN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const toggle = screen.getByRole('button', { name: 'Sidebar' })
    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(rail.closest('.app-shell')).toHaveClass('app-shell--rail-expanded')
    expect(within(rail).getByRole('link', { name: 'Patients' })).toBeInTheDocument()
    expect(window.localStorage.getItem('careloop.rail')).toBe('expanded')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(rail.closest('.app-shell')).not.toHaveClass('app-shell--rail-expanded')
    expect(window.localStorage.getItem('careloop.rail')).toBe('collapsed')
  })

  it('opens with the rail as it was left', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(screen.getByRole('button', { name: 'Sidebar' })).toHaveAttribute('aria-expanded', 'true')
    expect(rail.closest('.app-shell')).toHaveClass('app-shell--rail-expanded')
  })

  it('resizes the wide rail from its edge with the keys, collapsing past the minimum', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const shell = rail.closest('.app-shell') as HTMLElement
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })
    expect(handle).toHaveAttribute('aria-orientation', 'vertical')
    expect(handle).toHaveAttribute('aria-valuenow', '220')
    expect(handle).toHaveAttribute('aria-valuemin', '180')
    expect(handle).toHaveAttribute('aria-valuemax', '360')

    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(handle).toHaveAttribute('aria-valuenow', '236')
    expect(shell.style.getPropertyValue('--rail-width-expanded')).toBe('236px')
    expect(window.localStorage.getItem('careloop.railWidth')).toBe('236')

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
    expect(handle).toHaveAttribute('aria-valuenow', '220')
  })

  it('opens the wide rail at the width it was left', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    window.localStorage.setItem('careloop.railWidth', '300')
    renderAt('/patients', CLINICIAN)

    const handle = await screen.findByRole('separator', { name: 'Resize sidebar' })
    expect(handle).toHaveAttribute('aria-valuenow', '300')
  })

  it('keeps one account button in the top bar, named by the user and their role', async () => {
    renderAt('/patients', CLINICIAN)

    const header = await screen.findByRole('banner')
    // The name shows on the button; the role is hidden text.
    expect(await within(header).findByText('Priya Nair')).toBeInTheDocument()
    expect(within(header).getByText('Clinician')).toBeInTheDocument()
    const account = within(header).getByRole('button', { name: 'Priya Nair, Clinician' })
    expect(account).toHaveAttribute('aria-expanded', 'false')
    expect(within(header).getAllByRole('button')).toHaveLength(1)
    expect(within(header).queryByRole('combobox')).not.toBeInTheDocument()
    expect(header.closest('.app-shell')).not.toHaveClass('app-shell--sign-in')
    // Signed in, the brand is at the top of the rail, not in the light top bar (decision
    // ymarwaha/035).
    expect(within(header).queryByRole('link', { name: 'CareLoop' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CareLoop' }).closest('.app-rail')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'CareLoop' })).toHaveAttribute('href', '/')
  })

  it('opens the account panel with who is signed in and the settings, and closes it with Escape', async () => {
    renderAt('/patients', CLINICIAN)

    const header = await screen.findByRole('banner')
    const account = await within(header).findByRole('button', { name: 'Priya Nair, Clinician' })
    fireEvent.click(account)

    expect(account).toHaveAttribute('aria-expanded', 'true')
    const panel = document.getElementById(account.getAttribute('aria-controls') ?? '')
    expect(panel).not.toBeNull()
    expect(within(panel!).getByText('Signed in as')).toBeInTheDocument()
    expect(within(panel!).getByText('Priya Nair')).toBeInTheDocument()
    expect(within(panel!).getByText('Clinician')).toBeInTheDocument()
    expect(within(panel!).getByText('pnair@clinic.example')).toBeInTheDocument()
    const languages = within(panel!).getByRole('radiogroup', { name: 'Language' })
    expect(within(languages).getAllByRole('radio').map((r) => r.textContent)).toEqual(['ENEnglish', 'ESEspañolSpanish'])
    // Focus moves to the chosen language.
    expect(within(languages).getByRole('radio', { name: /English/ })).toHaveFocus()
    expect(within(panel!).getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument()
    expect(within(panel!).getByRole('button', { name: 'Log out' })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(account).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('pnair@clinic.example')).not.toBeInTheDocument()
    expect(account).toHaveFocus()
  })

  it('has only the wordmark when signed out, and no rail', async () => {
    renderAt('/sign-in', null)

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('link', { name: 'CareLoop' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(within(header).queryByRole('button')).not.toBeInTheDocument()
    expect(within(header).queryByText(/Local|Demo|Environment/)).not.toBeInTheDocument()
    // The bar is clear on sign-in only, so the backdrop runs to the top of the window.
    expect(header.closest('.app-shell')).toHaveClass('app-shell--sign-in')
  })

  it('keeps the skip link first, before the top bar and the rail', async () => {
    renderAt('/patients', CLINICIAN)

    await screen.findByRole('navigation', { name: 'Main' })
    const skip = screen.getAllByRole('link')[0]
    expect(skip).toHaveTextContent('Skip to main content')
    expect(skip).toHaveAttribute('href', '#main')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main')
  })

  it('switches the appearance from the account panel, the arrow keys moving between choices', async () => {
    renderAt('/patients', CLINICIAN)

    fireEvent.click(await screen.findByRole('button', { name: 'Priya Nair, Clinician' }))
    const appearance = screen.getByRole('radiogroup', { name: 'Appearance' })
    const light = within(appearance).getByRole('radio', { name: 'Light' })
    const dark = within(appearance).getByRole('radio', { name: 'Dark' })
    expect(light).toHaveAttribute('aria-checked', 'true')
    expect(dark).toHaveAttribute('tabindex', '-1')

    fireEvent.click(dark)
    expect(dark).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')

    dark.focus()
    fireEvent.keyDown(dark, { key: 'ArrowRight' }) // wraps to Light
    expect(light).toHaveFocus()
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('switches the shell to Spanish and keeps the user and the page', async () => {
    renderAt('/patients', CLINICIAN)

    const header = await screen.findByRole('banner')
    fireEvent.click(await within(header).findByRole('button', { name: 'Priya Nair, Clinician' }))
    fireEvent.click(screen.getByRole('radio', { name: /Español/ }))

    expect(document.documentElement.lang).toBe('es')
    expect(within(header).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
    expect(within(header).getByRole('radiogroup', { name: 'Idioma' })).toBeInTheDocument()
    expect(within(header).getByRole('radio', { name: /Español/ })).toHaveAttribute('aria-checked', 'true')
    expect(within(header).getByRole('button', { name: 'Priya Nair, Médico' })).toBeInTheDocument()
    expect(within(header).getAllByText('Priya Nair').length).toBeGreaterThan(0) // names are never translated
    const rail = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(rail).getByRole('link', { name: 'Pacientes' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Saltar al contenido principal')
    expect(screen.getByRole('button', { name: 'Barra lateral' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('the assigned patients in the rail', () => {
  it('lists them by name under Patients in the wide rail, each linking to their workspace', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const list = await within(rail).findByRole('group', { name: 'Assigned patients' })
    const links = await within(list).findAllByRole('link')
    // In name order; the work waiting (facts, conflicts, Failed) is in the link's name.
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Daniel Reyes', 'Maria Lopez, 4 waiting'])
    expect(links[0]).toHaveAttribute('href', '/patients/4')
    expect(links[1]).toHaveAttribute('href', '/patients/7')
    // The row shows the first name; the full name is the link's name and its tip.
    expect(links[1].querySelector('.app-rail__patient-name')).toHaveTextContent(/^Maria$/)
    expect(links[1].querySelector('.tip')).toHaveTextContent('Maria Lopez')
    expect(links[0]).not.toHaveAttribute('aria-current')
  })

  it('adds the last initial where two patients share a first name, and still finds by full name', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN, [patient(1, 'Jay Cooper'), patient(2, 'Jay Patel'), patient(3, 'Ana Ruiz')])

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const links = await within(rail).findAllByRole('link', { name: /Cooper|Patel|Ruiz/ })
    expect(links.map((link) => link.querySelector('.app-rail__patient-name')?.textContent)).toEqual([
      'Ana',
      'Jay C.',
      'Jay P.',
    ])
    fireEvent.change(within(rail).getByRole('searchbox', { name: 'Search patients' }), { target: { value: 'patel' } })
    expect(within(rail).getByRole('link', { name: 'Jay Patel' })).toBeInTheDocument()
    expect(within(rail).queryByRole('link', { name: 'Jay Cooper' })).not.toBeInTheDocument()
  })

  it('marks the open patient current on any of their tabs', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients/7/facts', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const maria = await within(rail).findByRole('link', { name: 'Maria Lopez, 4 waiting' })
    expect(maria).toHaveAttribute('aria-current', 'page')
    expect(within(rail).getByRole('link', { name: 'Daniel Reyes' })).not.toHaveAttribute('aria-current')
  })

  it('folds and shows the list with its chevron, and remembers the choice', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients/7/facts', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    await within(rail).findByRole('link', { name: 'Daniel Reyes' })
    const chevron = within(rail).getByRole('button', { name: 'Assigned patients' })
    const list = document.getElementById(chevron.getAttribute('aria-controls') ?? '')
    expect(list).not.toBeNull()
    expect(chevron).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(chevron)
    expect(chevron).toHaveAttribute('aria-expanded', 'false')
    expect(list).not.toBeVisible()
    expect(within(rail).queryByRole('link', { name: 'Daniel Reyes' })).not.toBeInTheDocument()
    expect(window.localStorage.getItem('careloop.railPatients')).toBe('closed')

    fireEvent.click(chevron)
    expect(chevron).toHaveAttribute('aria-expanded', 'true')
    expect(await within(rail).findByRole('link', { name: 'Daniel Reyes' })).toBeInTheDocument()
    expect(window.localStorage.getItem('careloop.railPatients')).toBe('open')
  })

  it('opens with the list folded if it was left folded, and does not load it', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    window.localStorage.setItem('careloop.railPatients', 'closed')
    const fetch = renderAt('/patients/7/facts', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(rail).getByRole('button', { name: 'Assigned patients' })).toHaveAttribute('aria-expanded', 'false')
    // Patients and Account alone: no patient's link.
    expect(within(rail).getAllByRole('link')).toHaveLength(2)
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('/api/patients')
  })

  it('keeps the rail as icons alone, with no names and no chevron, when collapsed', async () => {
    renderAt('/patients/7/facts', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(rail).queryByRole('button', { name: 'Assigned patients' })).not.toBeInTheDocument()
    // Patients and Account alone: no patient's link.
    expect(within(rail).getAllByRole('link')).toHaveLength(2)
  })

  it('shows nothing under Patients when the list cannot load', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    const fetch = renderAt('/patients/7/facts', CLINICIAN, 'fails')

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/patients'))
    // Patients and Account alone: no patient's link.
    expect(within(rail).getAllByRole('link')).toHaveLength(2)
    expect(within(rail).getByRole('link', { name: 'Patients' })).toBeInTheDocument()
  })

  it('gives an admin no patient list', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/admin', ADMIN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(rail).queryByRole('button', { name: 'Assigned patients' })).not.toBeInTheDocument()
    expect(within(rail).queryByRole('group')).not.toBeInTheDocument()
  })

  it('filters the names as the user types, by name or MRN, ignoring case and accents', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN, [...PATIENTS, patient(9, 'José Álvarez')])

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const search = await within(rail).findByRole('searchbox', { name: 'Search patients' })
    // A row shows the first name; the link's accessible name (aria-label) is the full name.
    const names = () =>
      within(within(rail).getByRole('group')).getAllByRole('link').map((link) => link.getAttribute('aria-label'))

    fireEvent.change(search, { target: { value: 'jose alv' } })
    expect(names()).toEqual(['José Álvarez'])
    fireEvent.change(search, { target: { value: 'syn-00004' } })
    expect(names()).toEqual(['Daniel Reyes'])

    fireEvent.change(search, { target: { value: 'nobody' } })
    expect(within(rail).getByRole('status')).toHaveTextContent('No match')

    // Escape clears the field, and so does its clear button.
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).toHaveValue('')
    expect(names()).toHaveLength(3)
    fireEvent.change(search, { target: { value: 'maria' } })
    fireEvent.click(within(rail).getByRole('button', { name: 'Clear search' }))
    expect(search).toHaveValue('')
    expect(search).toHaveFocus()
  })

  it('moves from the search into the names with the down arrow', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    renderAt('/patients', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Main' })
    const search = await within(rail).findByRole('searchbox', { name: 'Search patients' })
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(within(rail).getByRole('link', { name: 'Daniel Reyes' })).toHaveFocus()
  })

  it('names the chevron and the work in Spanish', async () => {
    window.localStorage.setItem('careloop.rail', 'expanded')
    window.localStorage.setItem('careloop.language', 'es')
    renderAt('/patients/7/facts', CLINICIAN, PATIENTS)

    const rail = await screen.findByRole('navigation', { name: 'Principal' })
    expect(within(rail).getByRole('button', { name: 'Pacientes asignados' })).toBeInTheDocument()
    expect(await within(rail).findByRole('link', { name: 'Maria Lopez, 4 pendientes' })).toBeInTheDocument()
    expect(within(rail).getByRole('searchbox', { name: 'Buscar pacientes' })).toBeInTheDocument()
  })
})
