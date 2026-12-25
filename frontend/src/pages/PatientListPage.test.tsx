import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Patient, SummaryState } from '../api/client'
import { routes } from '../routes'
import { expectPath } from '../test-routes'
import { POLL_MS } from './DocumentsPage'
import { answerWorkspace, TEST_PATIENT } from './workspace.testing'

const NURSE = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }

const DANIEL: Patient = {
  ...TEST_PATIENT, waiting_count: 4, open_conflict_count: 2, failed_document_count: 1,
  open_concern_count: 1, summary_status: 'out_of_date',
}
const AISHA: Patient = {
  id: 6, mrn: 'SYN-00377', full_name: 'Aisha Mensah', date_of_birth: '1955-01-10', age: 71,
  sex: 'female', waiting_count: 0, open_conflict_count: 0, failed_document_count: 0,
  reading_document_count: 0, open_concern_count: 0, summary_status: 'ready',
}

/** A fake backend with a signed-in nurse and `patients` as their list. `POST /patients`
 * adds the patient, or answers 409 for an MRN already listed. `overrides` answers a
 * request, such as `GET /api/patients`, in place of the fake. */
function fakeServer(patients: Patient[] = [DANIEL, AISHA], overrides: Record<string, () => Response> = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (`${method} ${url}` in overrides) return overrides[`${method} ${url}`]()
    if (url === '/api/auth/me') return Response.json(NURSE)
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === '/api/patients' && method === 'GET') return Response.json(patients)
    if (url === '/api/patients' && method === 'POST') {
      const body = JSON.parse(String(init!.body)) as Record<string, string | null>
      const mrn = String(body.mrn).toUpperCase()
      if (patients.some((p) => p.mrn === mrn)) {
        return Response.json({ detail: `The MRN ${mrn} is already in use.` }, { status: 409 })
      }
      return Response.json({
        id: 9, mrn, full_name: body.full_name, date_of_birth: body.date_of_birth, age: null,
        sex: body.sex, waiting_count: 0, open_conflict_count: 0, failed_document_count: 0,
        reading_document_count: 0, summary_status: 'none',
      }, { status: 201 })
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderList() {
  const router = createMemoryRouter(routes, { initialEntries: ['/patients'] })
  render(<RouterProvider router={router} />)
  return router
}

function rowOf(name: string): HTMLElement {
  return screen.getByRole('link', { name }).closest('tr')!
}

/** The names a screen reader hears for the pills in `element` (a row or the Start here
 * card): each pill's one visually hidden span, since its count and words are
 * `aria-hidden`. */
function pills(element: HTMLElement): (string | null)[] {
  return [...element.querySelectorAll('.need .visually-hidden')].map((name) => name.textContent)
}

async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Create patient' }))
  return screen.getByRole('form', { name: 'Create patient' })
}

/** Types into each field named by the start of its label: "MRN" finds "MRN (required)". */
function fill(form: HTMLElement, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(within(form).getByLabelText(label, { exact: false }), { target: { value } })
  }
}

describe('the patient list', () => {
  it('lists each assigned patient with age, sex, MRN and what needs attention', async () => {
    fakeServer()
    renderList()

    expect(await screen.findByRole('heading', { level: 1, name: 'My patients' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const daniel = rowOf('Daniel Reyes')
    expect(within(daniel).getByText('58 y · Male')).toBeInTheDocument()
    expect(within(daniel).getByText('SYN-00412')).toHaveClass('mono')
    expect(pills(daniel)).toContain('4 facts to review')
    expect(document.title).toBe('My patients – CareLoop')
    // One short line under the heading; the long sentence is visually hidden.
    expect(screen.getByText('2 patients assigned to you')).toBeInTheDocument()
  })

  it('shows what needs attention as pills in words, no zeros, and the summary status', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent)
    expect(headers).toEqual(['Patient', 'Needs attention', 'Summary'])
    const cells = (name: string) => within(rowOf(name)).getAllByRole('cell')
    expect(pills(rowOf('Daniel Reyes'))).toEqual([
      '4 facts to review', '2 possible conflicts', '1 failed document for Daniel Reyes', '1 open patient concern',
    ])
    // Each pill shows its count, with its words in a tip, and each row has two cells
    // besides the name: the chevron is decoration.
    expect(cells('Daniel Reyes')).toHaveLength(2)
    expect(within(rowOf('Daniel Reyes')).getAllByText('4 facts to review', { selector: '.tip' })).toHaveLength(1)
    expect(cells('Daniel Reyes')[1]).toHaveTextContent('Out of date')
    // A screen reader hears the failed count as one sentence that names the patient.
    expect(within(rowOf('Daniel Reyes')).getByRole('link', { name: '1 failed document for Daniel Reyes' }))
      .toHaveAttribute('href', `/patients/${DANIEL.id}/documents`)
    // Nothing waiting: no pill and no "0", only a dash that reads "Nothing waiting".
    expect(pills(rowOf('Aisha Mensah'))).toEqual([])
    expect(cells('Aisha Mensah')[0]).toHaveTextContent('Nothing waiting')
    expect(within(rowOf('Aisha Mensah')).queryByText('0')).not.toBeInTheDocument()
    expect(cells('Aisha Mensah')[1]).toHaveTextContent('Up to date')
  })

  it('gives each pill its meaning’s tone, and a patient with no work has none', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const tones = (name: string) =>
      [...rowOf(name).querySelectorAll('.need .status-label')].map((pill) => pill.className)
    expect(tones('Daniel Reyes')).toEqual([
      'status-label status-label--ai',
      'status-label status-label--caution',
      'status-label status-label--caution',
      'status-label status-label--caution',
    ])
    expect(tones('Aisha Mensah')).toEqual([])
  })

  it('says in a visually hidden sentence what is open across the list', async () => {
    fakeServer()
    renderList()

    expect(await screen.findByText(
      'Patients assigned to you. 4 facts to review and 2 possible conflicts are open. 1 document could not be read.',
    )).toBeInTheDocument()
  })

  it('does not say nothing is waiting while documents failed or are still being read', async () => {
    fakeServer([
      { ...DANIEL, waiting_count: 0, open_conflict_count: 0, failed_document_count: 3 },
      { ...AISHA, reading_document_count: 2 },
    ])
    renderList()

    expect(await screen.findByText(
      'Patients assigned to you. 3 documents could not be read. 2 documents are still being read.',
    )).toBeInTheDocument()
    expect(screen.queryByText(/Nothing is waiting/)).not.toBeInTheDocument()
  })

  it('says nothing is waiting only when every count is zero', async () => {
    fakeServer([AISHA])
    renderList()

    expect(await screen.findByText('Patients assigned to you. Nothing is waiting for review.')).toBeInTheDocument()
  })

  it('loads the list again while a document is being read, and stops once none is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let loads = 0
    fakeServer([DANIEL, AISHA], {
      'GET /api/patients': () => {
        loads += 1
        return Response.json(loads === 1
          ? [{ ...DANIEL, failed_document_count: 0, reading_document_count: 1 }, AISHA]
          : [DANIEL, AISHA])
      },
    })
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const failedLink = { name: '1 failed document for Daniel Reyes' }
    expect(screen.queryByRole('link', failedLink)).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await screen.findByRole('link', failedLink)).toBeInTheDocument()

    const settled = loads
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(loads).toBe(settled)
    vi.useRealTimers()
  })

  it('sorts by name until another column is picked, and a second click reverses it', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const names = () => screen.getAllByRole('rowheader').map((cell) => within(cell).getByRole('link').textContent)
    const header = (name: string) => screen.getByRole('columnheader', { name })
    expect(names()).toEqual(['Aisha Mensah', 'Daniel Reyes'])
    expect(header('Patient')).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByText('2 patients, sorted by name, A to Z.')).toBeInTheDocument()

    fireEvent.click(within(header('Needs attention')).getByRole('button'))
    expect(header('Needs attention')).toHaveAttribute('aria-sort', 'ascending')
    expect(header('Patient')).not.toHaveAttribute('aria-sort')
    expect(names()).toEqual(['Aisha Mensah', 'Daniel Reyes'])

    fireEvent.click(within(header('Needs attention')).getByRole('button'))
    expect(header('Needs attention')).toHaveAttribute('aria-sort', 'descending')
    expect(names()).toEqual(['Daniel Reyes', 'Aisha Mensah'])
    expect(screen.getByText('2 patients, sorted by work waiting, most first.')).toBeInTheDocument()
  })

  it('sorts by summary with the ones that need a look first', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const names = () => screen.getAllByRole('rowheader').map((cell) => within(cell).getByRole('link').textContent)
    fireEvent.click(within(screen.getByRole('columnheader', { name: 'Summary' })).getByRole('button'))
    // Daniel's summary is out of date, Aisha's is up to date.
    expect(names()).toEqual(['Daniel Reyes', 'Aisha Mensah'])
    expect(screen.getByText('2 patients, sorted by summary, needing attention first.')).toBeInTheDocument()
  })

  it('links a patient’s Failed documents to their Documents tab', async () => {
    fakeServer()
    const router = renderList()

    const failed = await screen.findByRole('link', { name: '1 failed document for Daniel Reyes' })
    // The count and its words say it, not only the colour; Aisha, with none, has no link.
    expect(failed).toHaveTextContent('1 failed document')
    expect(within(rowOf('Aisha Mensah')).queryByRole('link', { name: /failed/ })).not.toBeInTheDocument()
    fireEvent.click(failed)

    await expectPath(router, '/patients/5/documents')
  })

  it.each<[SummaryState, string]>([
    ['none', 'None yet'], ['generating', 'Writing…'], ['ready', 'Up to date'],
    ['out_of_date', 'Out of date'], ['failed', 'Failed'],
  ])('names the summary status %s as “%s”', async (status, label) => {
    fakeServer([{ ...DANIEL, summary_status: status }])
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    expect(within(rowOf('Daniel Reyes')).getAllByRole('cell')[1]).toHaveTextContent(label)
  })

  it('opens a patient into their workspace', async () => {
    fakeServer()
    const router = renderList()

    expect(await screen.findByRole('link', { name: 'Daniel Reyes' })).toHaveAttribute('href', '/patients/5')
    fireEvent.click(screen.getByRole('link', { name: 'Daniel Reyes' }))
    await expectPath(router, '/patients/5/documents')
  })

  it('makes the whole row open the patient through the name, one tab stop', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    // The name's link covers the row (CSS on .data-table--interactive); the Failed pill
    // is its own link above it, and the sort buttons are in the header, outside the rows.
    expect(screen.getByRole('table')).toHaveClass('data-table--interactive')
    const links = within(rowOf('Daniel Reyes')).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/patients/5', '/patients/5/documents'])
    expect(links[0]).toHaveClass('data-table__row-link')
    expect(within(rowOf('Daniel Reyes')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says it is loading in a busy status region until the list arrives', async () => {
    fakeServer()
    renderList()

    const loading = await screen.findByText('Loading patients')
    expect(loading.closest('[role="status"]')).toHaveAttribute('aria-busy', 'true')
    await screen.findByRole('link', { name: 'Daniel Reyes' })
    expect(screen.queryByText('Loading patients')).not.toBeInTheDocument()
  })

  it('says so when no patient is assigned, with Create patient as the next step', async () => {
    fakeServer([])
    renderList()

    expect(await screen.findByText('No patients yet')).toBeInTheDocument()
    expect(screen.getByText(/No patients are assigned to you yet/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    // One Create patient, in the empty message, and Cancel gives focus back to it.
    const form = await openForm()
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create patient' })).toHaveFocus())
    expect(screen.getAllByRole('button', { name: 'Create patient' })).toHaveLength(1)
  })

  it('shows the server’s message when the list cannot be loaded, and Try again loads it', async () => {
    let fail = true
    fakeServer([DANIEL], {
      'GET /api/patients': () => (fail
        ? Response.json({ detail: 'The database is not answering.' }, { status: 503 })
        : Response.json([DANIEL])),
    })
    renderList()

    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('link', { name: 'Daniel Reyes' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

const CLINICIAN = { id: 2, email: 'pnair@clinic.example', full_name: 'Dr. Priya Nair', role: 'clinician' }

/** The lane tiles' group, and one tile in it by the start of its name. */
const tiles = () => screen.getByRole('group', { name: 'Show patients' })
const tile = (name: string) =>
  within(tiles()).getByRole('button', { name: (accessible) => accessible.startsWith(name) })
const listed = () => screen.getAllByRole('rowheader').map((cell) => within(cell).getByRole('link').textContent)

describe('lane tiles', () => {
  it('shows each kind of work’s total and how many patients carry it', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    // Each tile's name is its short word, its count and how many patients carry it, with
    // spaces between them, as a screen reader says it; its full name is in a tip.
    expect(within(tiles()).getAllByRole('button').map((button) => button.querySelector('.tip')?.textContent)).toEqual([
      'All patients', 'Facts to review', 'Possible conflicts', 'Failed documents', 'Reading now',
    ])
    for (const name of ['All 2', 'Facts 4 in 1 patient', 'Conflicts 2 in 1 patient', 'Failed 1 in 1 patient', 'Reading 0 in 0 patients']) {
      expect(within(tiles()).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(tile('All')).toHaveAttribute('aria-pressed', 'true')
    // Nothing to filter: a tile no patient is in is muted and cannot empty the table.
    expect(tile('Reading')).toBeDisabled()
  })

  it('filters the table to the patients with that work, and a second press shows everyone', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    fireEvent.click(tile('Conflicts'))
    expect(tile('Conflicts')).toHaveAttribute('aria-pressed', 'true')
    expect(tile('All')).toHaveAttribute('aria-pressed', 'false')
    expect(listed()).toEqual(['Daniel Reyes'])
    expect(screen.getByText(
      'Showing only patients with possible conflicts. 1 patient, sorted by name, A to Z.',
    )).toBeInTheDocument()

    fireEvent.click(tile('Conflicts'))
    expect(tile('All')).toHaveAttribute('aria-pressed', 'true')
    expect(listed()).toEqual(['Aisha Mensah', 'Daniel Reyes'])
    expect(screen.getByText('2 patients, sorted by name, A to Z.')).toBeInTheDocument()
  })

  it('keeps the chosen column’s order inside a filter', async () => {
    const MEERA: Patient = { ...AISHA, id: 7, mrn: 'SYN-10231', full_name: 'Meera Joshi', waiting_count: 15 }
    fakeServer([DANIEL, AISHA, MEERA])
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    fireEvent.click(tile('Facts'))
    expect(listed()).toEqual(['Daniel Reyes', 'Meera Joshi'])
    const header = screen.getByRole('columnheader', { name: 'Needs attention' })
    fireEvent.click(within(header).getByRole('button'))
    fireEvent.click(within(header).getByRole('button'))
    expect(listed()).toEqual(['Meera Joshi', 'Daniel Reyes'])
  })

  it('falls back to All when the pressed tile’s work is done while it is pressed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let loads = 0
    fakeServer([DANIEL, AISHA], {
      'GET /api/patients': () => {
        loads += 1
        return Response.json(loads === 1 ? [{ ...DANIEL, reading_document_count: 1 }, AISHA] : [DANIEL, AISHA])
      },
    })
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    fireEvent.click(tile('Reading'))
    expect(listed()).toEqual(['Daniel Reyes'])
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await waitFor(() => expect(listed()).toEqual(['Aisha Mensah', 'Daniel Reyes']))
    expect(tile('All')).toHaveAttribute('aria-pressed', 'true')
    expect(tile('Reading')).toBeDisabled()
    vi.useRealTimers()
  })

  it('shows everyone again when a patient is created, so the new one is in the table', async () => {
    fakeServer()
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })
    fireEvent.click(tile('Conflicts'))
    const form = await openForm()

    fill(form, { MRN: 'SYN-00500', 'Full name': 'Ben Ode' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    const link = await screen.findByRole('link', { name: 'Ben Ode' })
    await waitFor(() => expect(link).toHaveFocus())
    expect(tile('All')).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows no tiles and no search while there are no patients', async () => {
    fakeServer([])
    renderList()

    expect(await screen.findByText('No patients yet')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Show patients' })).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })
})

describe('search', () => {
  const JOSE: Patient = { ...AISHA, id: 8, mrn: 'SYN-00099', full_name: 'José Álvarez' }
  const search = () => screen.getByRole('searchbox', { name: 'Search by name or MRN' })

  it('filters by name or MRN as the user types, ignoring case and accents', async () => {
    fakeServer([DANIEL, AISHA, JOSE])
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })

    fireEvent.change(search(), { target: { value: 'jose' } })
    expect(listed()).toEqual(['José Álvarez'])
    fireEvent.change(search(), { target: { value: 'ALVAREZ' } })
    expect(listed()).toEqual(['José Álvarez'])
    fireEvent.change(search(), { target: { value: 'syn-00412' } })
    expect(listed()).toEqual(['Daniel Reyes'])
    expect(screen.getByText('Matching “syn-00412”. 1 patient, sorted by name, A to Z.')).toBeInTheDocument()
  })

  it('works with a lane tile, and says so when nothing matches', async () => {
    fakeServer([DANIEL, AISHA, JOSE])
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })

    fireEvent.click(tile('Conflicts'))
    fireEvent.change(search(), { target: { value: 'jose' } })
    expect(screen.queryByRole('rowheader')).not.toBeInTheDocument()
    // The page's one status region announces it, and the panel says it too.
    expect(screen.getByRole('status')).toHaveTextContent('No patient matches.')
    expect(screen.getAllByText('No patient matches.')).toHaveLength(2)
  })

  it('clears with the clear button, giving the field focus, and with Escape', async () => {
    fakeServer([DANIEL, AISHA, JOSE])
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })

    fireEvent.change(search(), { target: { value: 'daniel' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(listed()).toEqual(['Aisha Mensah', 'Daniel Reyes', 'José Álvarez'])
    expect(search()).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument()

    fireEvent.change(search(), { target: { value: 'aisha' } })
    fireEvent.keyDown(search(), { key: 'Escape' })
    expect(search()).toHaveValue('')
    expect(listed()).toHaveLength(3)
  })

  it('is cleared when a patient is created, so the new one is in the table', async () => {
    fakeServer()
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })
    fireEvent.change(search(), { target: { value: 'daniel' } })
    const form = await openForm()

    fill(form, { MRN: 'SYN-00500', 'Full name': 'Ben Ode' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    const link = await screen.findByRole('link', { name: 'Ben Ode' })
    await waitFor(() => expect(link).toHaveFocus())
    expect(search()).toHaveValue('')
  })
})

describe('Start here', () => {
  it('points a nurse at a failed document only, with a link to the Documents tab', async () => {
    fakeServer()
    const router = renderList()

    const card = await screen.findByRole('region', { name: 'Start here' })
    expect(within(card).getByText('Daniel Reyes')).toBeInTheDocument()
    expect(within(card).getByText('SYN-00412')).toBeInTheDocument()
    expect(within(card).getByText('DR')).toBeInTheDocument()
    // A nurse cannot decide facts or conflicts, so the card shows only what they can act on.
    expect(pills(card)).toEqual(['1 failed document'])
    fireEvent.click(within(card).getByRole('link', { name: 'Open documents' }))
    await expectPath(router, '/patients/5/documents')
  })

  it('points a clinician at open conflicts before facts, with every kind they can act on', async () => {
    fakeServer([DANIEL, AISHA], { 'GET /api/auth/me': () => Response.json(CLINICIAN) })
    renderList()

    const card = await screen.findByRole('region', { name: 'Start here' })
    expect(pills(card)).toEqual(['2 possible conflicts', '4 facts to review', '1 failed document'])
    expect(within(card).getByRole('link', { name: 'Open possible conflicts' }))
      .toHaveAttribute('href', '/patients/5/conflicts')
  })

  it('names nobody when nothing waits on this role', async () => {
    // Facts and conflicts wait on a clinician; a nurse has no failed document to fix.
    fakeServer([{ ...DANIEL, failed_document_count: 0 }, AISHA])
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    expect(screen.queryByRole('region', { name: 'Start here' })).not.toBeInTheDocument()
  })
})

describe('Create patient', () => {
  it('opens with focus on the MRN, and Cancel gives focus back to Create patient', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    await waitFor(() => expect(within(form).getByLabelText(/MRN/)).toHaveFocus())
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create patient' })).toHaveFocus())
  })

  it('opens as a modal dialog that Escape closes, giving focus back to Create patient', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    const dialog = screen.getByRole('dialog', { name: 'Create patient' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toContainElement(form)
    fireEvent.keyDown(within(form).getByLabelText(/MRN/), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create patient' })).toHaveFocus())
  })

  it('sends trimmed values with an unknown date of birth and sex as null', async () => {
    const fetchMock = fakeServer()
    renderList()
    const form = await openForm()

    fill(form, { MRN: '  syn-00500 ', 'Full name': ' Ana Ruiz ' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    await screen.findByRole('link', { name: 'Ana Ruiz' })
    expect(fetchMock).toHaveBeenCalledWith('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mrn: 'syn-00500', full_name: 'Ana Ruiz', date_of_birth: null, sex: null }),
    })
  })

  it('sends the date of birth and sex when given', async () => {
    const fetchMock = fakeServer()
    renderList()
    const form = await openForm()

    fill(form, { MRN: 'SYN-00500', 'Full name': 'Ana Ruiz', 'Date of birth': '1990-05-04', Sex: 'other' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    await screen.findByRole('link', { name: 'Ana Ruiz' })
    const sent = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![1]!
    expect(JSON.parse(String(sent.body))).toMatchObject({ date_of_birth: '1990-05-04', sex: 'other' })
  })

  it('adds the new patient in name order, focuses their link and announces it', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    fill(form, { MRN: 'SYN-00500', 'Full name': 'Ben Ode' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    const link = await screen.findByRole('link', { name: 'Ben Ode' })
    await waitFor(() => expect(link).toHaveFocus())
    const names = screen.getAllByRole('rowheader').map((cell) => within(cell).getByRole('link').textContent)
    expect(names).toEqual(['Aisha Mensah', 'Ben Ode', 'Daniel Reyes'])
    expect(screen.getByRole('status')).toHaveTextContent('Ben Ode is added and assigned to you.')
    expect(screen.queryByRole('form', { name: 'Create patient' })).not.toBeInTheDocument()
  })

  it('shows a taken MRN on its field, with focus there', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    fill(form, { MRN: 'syn-00412', 'Full name': 'Someone Else' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))

    const mrn = within(form).getByLabelText(/MRN/)
    await waitFor(() => expect(mrn).toHaveAccessibleDescription('The MRN SYN-00412 is already in use.'))
    expect(mrn).toHaveAttribute('aria-invalid', 'true')
    expect(mrn).toHaveFocus()
  })

  it('asks for a blank MRN or name without calling the server', async () => {
    const fetchMock = fakeServer()
    renderList()
    const form = await openForm()

    fill(form, { MRN: '   ', 'Full name': 'Ana Ruiz' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))
    const mrn = within(form).getByLabelText(/MRN/)
    expect(mrn).toHaveAccessibleDescription('Enter the MRN.')
    expect(mrn).toHaveFocus()

    fill(form, { MRN: 'SYN-00500', 'Full name': ' ' })
    fireEvent.click(within(form).getByRole('button', { name: 'Create patient' }))
    expect(within(form).getByLabelText(/Full name/)).toHaveAccessibleDescription('Enter the full name.')
    expect(within(form).getByLabelText(/Full name/)).toHaveFocus()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('shows any other refusal above the buttons, with focus on Create patient', async () => {
    fakeServer([DANIEL], {
      'POST /api/patients': () => Response.json({ detail: 'The server had a problem.' }, { status: 500 }),
    })
    renderList()
    const form = await openForm()

    fill(form, { MRN: 'SYN-00500', 'Full name': 'Ana Ruiz' })
    const submit = within(form).getByRole('button', { name: 'Create patient' })
    fireEvent.click(submit)

    expect(await within(form).findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(submit).toHaveFocus()
  })

  it('offers each sex the backend knows, and Not known', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    const options = within(within(form).getByLabelText(/Sex/)).getAllByRole('option')
    expect(options.map((option) => [option.getAttribute('value'), option.textContent])).toEqual([
      ['', 'Not known'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other'],
    ])
  })
})

// The same screen with Spanish chosen in the top bar. The patient's name, MRN and the
// server's own messages stay as written; every word the interface says changes.
describe('in Spanish', () => {
  beforeEach(() => window.localStorage.setItem('careloop.language', 'es'))
  afterEach(() => window.localStorage.clear())

  it('says the heading, the open work, the columns, each count and the foot in Spanish', async () => {
    fakeServer()
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const daniel = rowOf('Daniel Reyes')
    expect(screen.getByRole('heading', { level: 1, name: 'Mis pacientes' })).toBeInTheDocument()
    expect(document.title).toBe('Mis pacientes – CareLoop')
    expect(screen.getByText('2 pacientes asignados a usted')).toBeInTheDocument()
    expect(screen.getByText(
      'Pacientes asignados a usted. Quedan 4 datos por revisar y 2 posibles conflictos abiertos. 1 documento no se pudo leer.',
    )).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Paciente', 'Requiere atención', 'Resumen',
    ])
    expect(pills(daniel)).toEqual([
      '4 datos por revisar', '2 posibles conflictos', '1 documento fallido de Daniel Reyes', '1 inquietud abierta del paciente',
    ])
    expect(within(daniel).getAllByRole('cell')[1]).toHaveTextContent('Desactualizado')
    expect(within(daniel).getByText('58 años · Hombre')).toBeInTheDocument()
    expect(within(daniel).getByRole('link', { name: '1 documento fallido de Daniel Reyes' })).toBeInTheDocument()
    expect(within(rowOf('Aisha Mensah')).getAllByRole('cell')[0]).toHaveTextContent('Nada pendiente')
    expect(within(rowOf('Aisha Mensah')).getAllByRole('cell')[1]).toHaveTextContent('Al día')
    expect(screen.getByText('2 pacientes, ordenados por nombre, de la A a la Z.')).toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('columnheader', { name: 'Requiere atención' })).getByRole('button'))
    fireEvent.click(within(screen.getByRole('columnheader', { name: 'Requiere atención' })).getByRole('button'))
    expect(screen.getByText('2 pacientes, ordenados por trabajo pendiente, más primero.')).toBeInTheDocument()
  })

  it('agrees each word with a count of one', async () => {
    fakeServer([{ ...DANIEL, waiting_count: 1, open_conflict_count: 0, failed_document_count: 2, reading_document_count: 1 }])
    renderList()

    expect(await screen.findByText(
      'Pacientes asignados a usted. Queda 1 dato por revisar. 2 documentos no se pudieron leer. 1 documento se está leyendo todavía.',
    )).toBeInTheDocument()
    expect(screen.getByText('1 paciente, ordenado por nombre, de la A a la Z.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '2 documentos fallidos de Daniel Reyes' })).toBeInTheDocument()
  })

  it('says in Spanish when nothing is waiting', async () => {
    fakeServer([AISHA])
    renderList()
    expect(await screen.findByText('Pacientes asignados a usted. No hay nada pendiente de revisión.')).toBeInTheDocument()
  })

  it('offers Reintentar under the server’s own message', async () => {
    fakeServer([DANIEL], {
      'GET /api/patients': () => Response.json({ detail: 'The database is not answering.' }, { status: 503 }),
    })
    renderList()

    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('asks for the patient in Spanish and announces the new one', async () => {
    const fetchMock = fakeServer()
    renderList()
    fireEvent.click(await screen.findByRole('button', { name: 'Crear paciente' }))
    const form = screen.getByRole('form', { name: 'Crear paciente' })

    expect(within(form).getByLabelText('MRN (obligatorio)')).toBeInTheDocument()
    expect(within(form).getByLabelText('Fecha de nacimiento')).toBeInTheDocument()
    const sex = within(within(form).getByLabelText('Sexo')).getAllByRole('option')
    expect(sex.map((option) => option.textContent)).toEqual(['No consta', 'Mujer', 'Hombre', 'Otro'])
    expect(within(form).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()

    fireEvent.click(within(form).getByRole('button', { name: 'Crear paciente' }))
    expect(within(form).getByLabelText(/MRN/)).toHaveAccessibleDescription('Escriba el MRN.')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)

    fill(form, { MRN: 'SYN-00500', 'Nombre completo': 'Ana Ruiz' })
    fireEvent.click(within(form).getByRole('button', { name: 'Crear paciente' }))
    expect(await screen.findByText('Se añadió a Ana Ruiz y se le asignó a usted.')).toBeInTheDocument()
  })
})

describe('lane tiles, search and Start here in Spanish', () => {
  beforeEach(() => window.localStorage.setItem('careloop.language', 'es'))
  afterEach(() => window.localStorage.clear())

  it('names each tile, the filter, the search and the strip in Spanish, agreeing with each count', async () => {
    fakeServer([DANIEL, AISHA], { 'GET /api/auth/me': () => Response.json(CLINICIAN) })
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const group = screen.getByRole('group', { name: 'Mostrar pacientes' })
    for (const name of [
      'Todos 2', 'Datos 4 en 1 paciente', 'Conflictos 2 en 1 paciente', 'Fallidos 1 en 1 paciente', 'Leyendo 0 en 0 pacientes',
    ]) {
      expect(within(group).getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(within(group).getByRole('button', { name: /^Conflictos/ }))
    expect(screen.getByText(
      'Solo se muestran pacientes con posibles conflictos. 1 paciente, ordenado por nombre, de la A a la Z.',
    )).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar por nombre o MRN' }), { target: { value: 'zzz' } })
    expect(screen.getByRole('status')).toHaveTextContent('Ningún paciente coincide.')
    fireEvent.click(screen.getByRole('button', { name: 'Borrar búsqueda' }))

    const card = screen.getByRole('region', { name: 'Empiece aquí' })
    expect(pills(card)).toEqual(['2 posibles conflictos', '4 datos por revisar', '1 documento fallido'])
    expect(within(card).getByRole('link', { name: 'Ver los posibles conflictos' }))
      .toHaveAttribute('href', '/patients/5/conflicts')
  })
})
