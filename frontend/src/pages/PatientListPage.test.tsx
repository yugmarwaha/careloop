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
    expect(tile('Reading')).toBeDisabled()
    vi.useRealTimers()
  })
})

describe('search', () => {
  const JOSE: Patient = { ...AISHA, id: 8, mrn: 'SYN-00099', full_name: 'José Álvarez' }
  const search = () => screen.getByRole('searchbox', { name: 'Search by name or MRN' })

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
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create patient' })).toHaveFocus())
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
    expect(screen.getByText('1 paciente, ordenado por nombre, de la A a la Z.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '2 documentos fallidos de Daniel Reyes' })).toBeInTheDocument()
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
