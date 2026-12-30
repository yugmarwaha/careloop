import { cleanup, act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Patient } from '../api/client'
import { routes } from '../routes'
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
function fakeServer(patients: Patient[] = [DANIEL, AISHA], overrides: Record<string, () => Response | Promise<Response>> = {}) {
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

function renderList(path = '/patients?view=all') {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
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
  fireEvent.click(await screen.findByRole('button', { name: 'Add patient' }))
  return screen.getByRole('form', { name: 'Create patient' })
}

/** Types into each field named by the start of its label: "MRN" finds "MRN (required)". */
function fill(form: HTMLElement, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(within(form).getByLabelText(label, { exact: false }), { target: { value } })
  }
}

describe('the patient list', () => {
  it("names the summary statuses", async () => {
    for (const [status, label] of [
      ['none', 'None yet'], ['generating', 'Writing…'], ['ready', 'Up to date'],
      ['out_of_date', 'Out of date'], ['failed', 'Failed'],
    ] as const) {
      fakeServer([{ ...DANIEL, summary_status: status }])
      renderList()

      await screen.findByRole('link', { name: 'Daniel Reyes' })
      expect(within(rowOf('Daniel Reyes')).getAllByRole('cell')[1]).toHaveTextContent(label)
      cleanup()
    }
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
    expect(screen.queryByRole('button', { name: /^Reading/ })).not.toBeInTheDocument()
    vi.useRealTimers()
  })
})

describe('search', () => {
  const JOSE: Patient = { ...AISHA, id: 8, mrn: 'SYN-00099', full_name: 'José Álvarez' }
  const search = () => screen.getByRole('searchbox', { name: 'Search by name or MRN' })

  it('keeps search in the patient header and focuses it with the slash shortcut', async () => {
    fakeServer([DANIEL, AISHA])
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })

    const header = screen.getByRole('heading', { level: 1 }).closest('header')
    expect(header).toContainElement(search())
    expect(header).toContainElement(screen.getByRole('button', { name: 'Add patient' }))
    fireEvent.keyDown(document, { key: '/' })
    expect(search()).toHaveFocus()
  })

  it('answers the slash shortcut as soon as the search box appears', async () => {
    fakeServer([DANIEL, AISHA])
    let focused: boolean | undefined
    const observer = new MutationObserver(() => {
      const box = screen.queryByRole('searchbox')
      if (!box || focused !== undefined) return
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
      focused = document.activeElement === box
    })
    observer.observe(document.body, { childList: true, subtree: true })
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })
    observer.disconnect()
    expect(focused).toBe(true)
  })

  it('finds part of a name or MRN whatever the case or accents', async () => {
    fakeServer([DANIEL, AISHA, JOSE])
    renderList()
    await screen.findByRole('link', { name: 'Daniel Reyes' })

    for (const query of ['jose alv', 'JOSÉ', ' syn-00099 ']) {
      fireEvent.change(search(), { target: { value: query } })
      expect(listed()).toEqual(['José Álvarez'])
    }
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
})

describe('Create patient', () => {
  it('opens as a modal dialog that Escape closes, giving focus back to Create patient', async () => {
    fakeServer()
    renderList()
    const form = await openForm()

    const dialog = screen.getByRole('dialog', { name: 'Create patient' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toContainElement(form)
    fireEvent.keyDown(within(form).getByLabelText(/MRN/), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add patient' })).toHaveFocus())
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
})

// The same screen with Spanish chosen in the top bar. The patient's name, MRN and the
// server's own messages stay as written; every word the interface says changes.
describe('in Spanish', () => {
  beforeEach(() => window.localStorage.setItem('careloop.language', 'es'))
  afterEach(() => window.localStorage.clear())

  it('agrees each word with a count of one', async () => {
    fakeServer([{ ...DANIEL, waiting_count: 1, open_conflict_count: 0, failed_document_count: 2, reading_document_count: 1 }])
    renderList()

    expect(await screen.findByText(
      'Pacientes asignados a usted. Queda 1 dato por revisar. 2 documentos no se pudieron leer. 1 documento se está leyendo todavía.',
    )).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Ordenar por' })).toHaveValue('newest')
    expect(screen.getByRole('link', { name: '2 documentos fallidos de Daniel Reyes' })).toBeInTheDocument()
  })

  it('asks for the patient in Spanish and announces the new one', async () => {
    const fetchMock = fakeServer()
    renderList()
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir paciente' }))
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

describe('quick picks, search and brief in Spanish', () => {
  beforeEach(() => window.localStorage.setItem('careloop.language', 'es'))
  afterEach(() => window.localStorage.clear())

  it('names each filter, the search and the brief in Spanish, agreeing with each count', async () => {
    fakeServer([DANIEL, AISHA], { 'GET /api/auth/me': () => Response.json(CLINICIAN) })
    renderList()

    await screen.findByRole('link', { name: 'Daniel Reyes' })
    const group = screen.getByRole('group', { name: 'Mostrar pacientes' })
    for (const name of [
      'Todos 2', 'Revisar datos 1', 'Conflictos 1', 'Cargas 1', 'Inquietudes 1',
    ]) {
      expect(within(group).getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(within(group).getByRole('button', { name: /^Conflictos/ }))
    expect(listed()).toEqual(['Daniel Reyes'])

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar por nombre o MRN' }), { target: { value: 'zzz' } })
    expect(screen.getByRole('status')).toHaveTextContent('Ningún paciente coincide.')
    fireEvent.click(screen.getByRole('button', { name: 'Borrar búsqueda' }))

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalles de Daniel Reyes' }))
    expect(pills(rowOf('Daniel Reyes'))).toContain('2 posibles conflictos')
    expect(screen.getByRole('link', { name: 'Revisar historia' }))
      .toHaveAttribute('href', '/patients/5/conflicts')
  })
})

describe('Rounds', () => {
  it('disables quick picks without any patients to show', async () => {
    fakeServer([AISHA])
    renderList()
    await screen.findByText('Aisha Mensah')
    expect(tile('Conflicts')).toBeDisabled()
    expect(tile('All')).toBeEnabled()
  })

  it('sorts uploads and limits Today to rows with an actual upload today', async () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    fakeServer([
      { ...DANIEL, latest_document_at: new Date().toISOString() },
      { ...AISHA, latest_document_at: yesterday.toISOString() },
      { ...AISHA, id: 7, full_name: 'Ada West', latest_document_at: null },
    ])
    renderList()
    await screen.findByText('Daniel Reyes')
    expect(listed()).toEqual(['Daniel Reyes','Aisha Mensah','Ada West'])
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'oldest' } })
    expect(listed()).toEqual(['Aisha Mensah','Daniel Reyes','Ada West'])
    fireEvent.change(screen.getByRole('combobox', { name: 'Received' }), { target: { value: 'today' } })
    expect(listed()).toEqual(['Daniel Reyes'])
  })

  it('keeps a concern in the same text layout while loading its full message', async () => {
    const preview = 'Please check my record.'
    const message = preview + ' I received a different document.'
    let resolve!: (response: Response) => void
    const pending = new Promise<Response>(done => { resolve = done })
    fakeServer([{ ...AISHA, open_concern_count: 1,
      work_previews: { concerns: { issue: preview, source: 'report.pdf' } },
    }], { 'GET /api/patients/6/concerns?status=open': () => pending })
    renderList()
    fireEvent.click(await screen.findByRole('button', { name: 'Show details for Aisha Mensah' }))
    const review = screen.getByRole('link', { name: 'Review chart' })
    const details = review.closest('tr')!
    expect(details.querySelector('.brief-loading')).toBeNull()
    expect(within(details).getByText(preview)).toBeVisible()
    resolve(Response.json([{ message }]))
    expect(await within(details).findByText(message)).toBeVisible()
    expect(within(details).getByRole('link', { name: 'Review chart' })).toBe(review)
  })

  it('keeps each opened row open until it is closed, through opening another, sorting, filtering and searching', async () => {
    const concern = { open_concern_count: 1, work_previews: { concerns: { issue: 'Please check.', source: 'report.pdf' } } }
    fakeServer([
      { ...AISHA, ...concern, latest_document_at: '2026-01-02T00:00:00Z' },
      { ...AISHA, ...concern, id: 7, full_name: 'Ada West', latest_document_at: '2026-01-01T00:00:00Z' },
    ], {
      'GET /api/patients/6/concerns?status=open': () => Response.json([{ message: 'Please check.' }]),
      'GET /api/patients/7/concerns?status=open': () => Response.json([{ message: 'Please check.' }]),
    })
    renderList('/patients')
    const toggle = (name: string) => screen.getByRole('button', { name: 'Show details for ' + name })
    const isOpen = (name: string) => toggle(name).getAttribute('aria-expanded')
    await screen.findByRole('link', { name: 'Aisha Mensah' })
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['true', 'false'])

    // Sorting moves another patient to the top. The row that started open stays open.
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'oldest' } })
    expect(listed()).toEqual(['Ada West', 'Aisha Mensah'])
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['true', 'false'])

    fireEvent.click(toggle('Ada West'))
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['true', 'true'])
    expect(screen.getAllByRole('link', { name: 'Review chart' })).toHaveLength(2)

    fireEvent.click(tile('Concerns'))
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['true', 'true'])

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nobody' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['true', 'true'])

    fireEvent.click(toggle('Aisha Mensah'))
    expect([isOpen('Aisha Mensah'), isOpen('Ada West')]).toEqual(['false', 'true'])
  })

  it('starts each list with its own first row open, whatever was searched in the last one', async () => {
    fakeServer([
      { ...AISHA, open_concern_count: 1, latest_document_at: '2026-01-02T00:00:00Z' },
      { ...AISHA, open_concern_count: 1, id: 7, full_name: 'Ada West', latest_document_at: '2026-01-01T00:00:00Z' },
    ])
    const router = renderList()
    await screen.findByRole('link', { name: 'Ada West' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } })
    await act(() => router.navigate('/patients'))
    expect(listed()).toEqual(['Aisha Mensah', 'Ada West'])
    expect(screen.getByRole('button', { name: 'Show details for Aisha Mensah' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Show details for Ada West' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the open row when a background refresh puts another patient first', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const aisha = { ...AISHA, reading_document_count: 1, latest_document_at: '2026-01-02T00:00:00Z' }
    const ada = { ...aisha, id: 7, full_name: 'Ada West', latest_document_at: '2026-01-03T00:00:00Z' }
    let loads = 0
    fakeServer([], { 'GET /api/patients': () => Response.json(++loads === 1 ? [aisha] : [aisha, ada]) })
    renderList('/patients')
    await screen.findByRole('link', { name: 'Aisha Mensah' })
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await waitFor(() => expect(listed()).toEqual(['Ada West', 'Aisha Mensah']))
    expect(screen.getByRole('button', { name: 'Show details for Aisha Mensah' })).toHaveAttribute('aria-expanded', 'true')
    vi.useRealTimers()
  })

  it('retires closing details from keyboard navigation and survives a quick reversal', async () => {
    fakeServer([{ ...AISHA, open_concern_count: 1 }], {
      'GET /api/patients/6/concerns?status=open': () => Response.json([{ message: 'Please check this.' }]),
    })
    renderList()
    const toggle = await screen.findByRole('button', { name: 'Show details for Aisha Mensah' })
    fireEvent.click(toggle)
    const details = (await screen.findByText('Please check this.')).closest('tr')!
    // jsdom has no transition clock. Keep the outgoing height transition pending.
    const body = details.querySelector('td > div')!
    let finish!: () => void
    const finished = new Promise<void>(done => { finish = done })
    Object.defineProperty(body, 'getAnimations', { value: () => [{ transitionProperty: 'height', finished }] })
    fireEvent.click(toggle)
    expect(details).toHaveAttribute('inert')
    expect(screen.queryByRole('link', { name: 'Review chart' })).toBeNull()
    fireEvent.click(toggle)
    await act(async () => finish())
    expect(details).not.toHaveAttribute('inert')
    expect(screen.getByRole('link', { name: 'Review chart' }).closest('tr')).toBe(details)
  })

  it('loads a brief only on expansion, retries, and orders quotes by record date with original page links', async () => {
    let calls = 0
    const fetch = fakeServer([DANIEL], {
      'GET /api/patients/5/documents': () => Response.json([
        { id: 7, document_date: '2026-01-03', created_at: '2026-02-01' },
        { id: 8, document_date: '2026-01-01', created_at: '2026-02-02' },
      ]),
      'GET /api/patients/5/conflicts': () => ++calls === 1
        ? Response.json({ detail: 'Temporary error' }, { status: 500 })
        : Response.json({ conflicts: [{
          status: 'open', reasons: ['Different allergy records'], facts: [
            { id: 2, document_id: 8, document_filename: 'older.pdf', extracted: { quote: 'Allergy noted', page: 4 } },
            { id: 1, document_id: 7, document_filename: 'newer.pdf', extracted: { quote: 'No known allergies', page: 2 } },
          ],
        }] }),
    })
    renderList()
    const button = await screen.findByRole('button', { name: 'Show details for Daniel Reyes' })
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('/api/patients/5/conflicts')
    fireEvent.click(button)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await screen.findByText('Different allergy records')
    const quotes = screen.getAllByRole('link', { name: /\.pdf/ })
    expect(quotes[0]).toHaveTextContent('No known allergies')
    expect(quotes[0]).toHaveAttribute('href', '/api/documents/7/file#page=2')
    expect(quotes[1]).toHaveAttribute('href', '/api/documents/8/file#page=4')
    fireEvent.click(button)
    expect(screen.queryByText('Different allergy records')).not.toBeInTheDocument()
  })
})
