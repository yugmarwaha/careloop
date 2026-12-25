import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_UPLOAD_BYTES, type Concern, type PatientDocument, type Role } from '../api/client'
import { routes } from '../routes'
import { expectPath } from '../test-routes'
import { POLL_MS } from './DocumentsPage'
import { answerWorkspace, TEST_PATIENT } from './workspace.testing'

const PATIENT = TEST_PATIENT.id

function signedIn(role: Role) {
  return { id: 2, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role }
}

function doc(id: number, filename: string, extra: Partial<PatientDocument> = {}): PatientDocument {
  return {
    id,
    patient_id: PATIENT,
    filename,
    mime_type: 'application/pdf',
    doc_type: 'unknown',
    document_date: null,
    status: 'done',
    failure_reason: null,
    uploaded_by: 2,
    uploaded_by_name: 'Nkem Okafor',
    fact_count: 0,
    created_at: `2026-11-2${id}T10:00:00Z`,
    updated_at: `2026-11-2${id}T10:00:00Z`,
    portal_hidden_at: null,
    portal_hidden_by_name: null,
    portal_hidden_reason: null,
    ...extra,
  }
}

/** A fake documents backend for patient 5. `afterPoll` lets a test move a document
 * along each time the list is fetched, as the worker would. Every request is
 * recorded in `calls`, with the upload's form fields. */
function fakeServer(options: {
  role?: Role
  documents?: PatientDocument[]
  uploadAnswer?: Response
  /** The patient's open concerns, for the Patient concerns panel. */
  concerns?: Concern[]
} = {}) {
  const documents = options.documents ?? [
    doc(1, 'labs_1020.pdf', { doc_type: 'lab_report', document_date: '2026-10-20', fact_count: 5 }),
    doc(2, 'referral_letter.pdf', {
      status: 'failed',
      failure_reason:
        'referral_letter.pdf could not be read. The AI service did not respond after 3 attempts. The file is saved; try Retry.',
    }),
  ]
  const calls: string[] = []
  const bodies: Record<string, unknown>[] = []
  const concerns = [...(options.concerns ?? [])]
  const uploads: Record<string, string>[] = []
  const state: { afterPoll: (list: PatientDocument[]) => void } = { afterPoll: () => {} }

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    if (body) bodies.push(body)
    let match: RegExpMatchArray | null
    if (url === '/api/auth/me') return Response.json(signedIn(options.role ?? 'nurse'))
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === `/api/patients/${PATIENT}/documents` && method === 'GET') {
      const answer = Response.json([...documents].sort((a, b) => b.id - a.id))
      state.afterPoll(documents)
      return answer
    }
    if (url === `/api/patients/${PATIENT}/documents` && method === 'POST') {
      const form = init!.body as FormData
      const file = form.get('file') as File
      uploads.push({
        file: file.name,
        doc_type: String(form.get('doc_type')),
        document_date: String(form.get('document_date')),
      })
      if (options.uploadAnswer) return options.uploadAnswer
      const added = doc(documents.length + 1, file.name, {
        status: 'queued',
        doc_type: form.get('doc_type') as PatientDocument['doc_type'],
      })
      documents.push(added)
      return Response.json(added, { status: 201 })
    }
    if (url === `/api/patients/${PATIENT}/concerns?status=open`) {
      return Response.json(concerns.filter((c) => c.status === 'open'))
    }
    if ((match = url.match(/^\/api\/concerns\/(\d+)\/answer$/))) {
      const found = concerns.find((c) => c.id === Number(match![1]))!
      Object.assign(found, {
        status: 'answered', answer: body!.answer, answered_by_name: 'Nkem Okafor',
        answered_at: '2026-12-05T10:00:00Z',
      })
      return Response.json(found)
    }
    if ((match = url.match(/^\/api\/documents\/(\d+)\/portal-visibility$/))) {
      const found = documents.find((d) => d.id === Number(match![1]))!
      Object.assign(found, body!.hidden
        ? { portal_hidden_at: '2026-12-05T10:00:00Z', portal_hidden_by_name: 'Nkem Okafor', portal_hidden_reason: body!.reason }
        : { portal_hidden_at: null, portal_hidden_by_name: null, portal_hidden_reason: null })
      return Response.json(found)
    }
    if ((match = url.match(/^\/api\/documents\/(\d+)\/retry$/))) {
      const found = documents.find((d) => d.id === Number(match![1]))!
      Object.assign(found, { status: 'queued', failure_reason: null })
      return Response.json(found)
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, uploads, documents, state, bodies }
}

function openDocuments() {
  const router = createMemoryRouter(routes, { initialEntries: [`/patients/${PATIENT}`] })
  render(<RouterProvider router={router} />)
  return router
}

function rowOf(filename: string): HTMLElement {
  return screen.getByRole('link', { name: filename }).closest('tr')!
}

/** Opens the upload form from the card's header button. */
function openForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }))
}

function pick(file: File) {
  fireEvent.change(screen.getByLabelText(/^File/), { target: { files: [file] } })
}

/** The form's drop strip, where the chosen file shows as "Selected: name (size)". The name
 * sits in its own element, so the text is read from the strip as a whole. */
function selectedFile(): HTMLElement {
  return document.querySelector<HTMLElement>('.drop-zone__text') as HTMLElement
}

const PDF = () => new File(['%PDF-1.7 fake'], 'rx_northside.pdf', { type: 'application/pdf' })

afterEach(() => {
  vi.useRealTimers()
})

describe('the Documents tab', () => {
  it('opens on Documents and lists the patient’s documents, newest first', async () => {
    fakeServer()
    const router = openDocuments()

    await screen.findByRole('link', { name: 'labs_1020.pdf' })
    await expectPath(router, `/patients/${PATIENT}/documents`)
    expect(screen.getByRole('link', { name: 'Documents' })).toHaveAttribute('aria-current', 'page')
    // The link's name is the file name alone: its icon and its "Opens in a new tab" tip
    // are aria-hidden (decision ymarwaha/034).
    const names = screen.getAllByRole('row').slice(1).map((row) => within(within(row).getAllByRole('cell')[0]).getAllByRole('link')[0])
      .map((link) => link.querySelector('.documents-table__name')!.textContent)
    expect(names).toEqual(['referral_letter.pdf', 'labs_1020.pdf'])

    const done = rowOf('labs_1020.pdf')
    expect(within(done).getByText('Lab report')).toBeInTheDocument()
    expect(within(done).getByText('20 Oct 2026')).toBeInTheDocument()
    expect(within(done).getByText('Done · 5 facts')).toBeInTheDocument()
    expect(within(done).getByText('Nkem Okafor')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'labs_1020.pdf' })).toHaveAttribute('href', '/api/documents/1/file')
  })

  it('shows a failed document’s reason in plain words, with Retry', async () => {
    const server = fakeServer()
    openDocuments()

    const alert = await screen.findByText(/referral_letter.pdf could not be read/)
    expect(alert.closest('[role="alert"]')).toBeInTheDocument()
    expect(within(rowOf('referral_letter.pdf')).getByText('Failed')).toBeInTheDocument()
    const headingLoads = () => server.calls.filter((call) => call === `GET /api/patients/${PATIENT}`).length
    const before = headingLoads()

    fireEvent.click(within(rowOf('referral_letter.pdf')).getByRole('button', { name: 'Retry referral_letter.pdf' }))

    await waitFor(() => expect(within(rowOf('referral_letter.pdf')).getByText('Queued')).toBeInTheDocument())
    expect(server.calls).toContain('POST /api/documents/2/retry')
    await waitFor(() => expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument())
    // The heading loads again, so its Failed documents notice and count follow the Retry.
    await waitFor(() => expect(headingLoads()).toBe(before + 1))
  })

  it('shows each document as a pipeline with its current step marked', async () => {
    fakeServer()
    openDocuments()

    await screen.findByRole('table')
    const steps = within(rowOf('referral_letter.pdf')).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual(['Queued', 'Reading', 'Failed'])
    expect(steps[2]).toHaveAttribute('aria-current', 'step')
  })

  it('uploads the file with its type and date, and shows it as Queued at once', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    openForm()
    // Focus moves into the form, onto the file input.
    expect(screen.getByLabelText(/^File/)).toHaveFocus()
    pick(PDF())
    expect(selectedFile()).toHaveTextContent(/^Selected: rx_northside\.pdf/)
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'prescription' } })
    fireEvent.change(screen.getByLabelText('Document date (if known)'), { target: { value: '2026-10-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    await screen.findByRole('link', { name: 'rx_northside.pdf' })
    expect(server.uploads).toEqual([
      { file: 'rx_northside.pdf', doc_type: 'prescription', document_date: '2026-10-02' },
    ])
    expect(within(rowOf('rx_northside.pdf')).getByText('Queued')).toBeInTheDocument()
    // The form closes, a screen reader hears the upload, and keyboard focus goes back to
    // the button that opened it.
    expect(screen.queryByLabelText('Document type')).not.toBeInTheDocument()
    expect(screen.getByText('Uploaded rx_northside.pdf. It is queued for reading.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upload document' })).toHaveFocus())
  })

  it('closes the form on Cancel without uploading, and returns focus to its button', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    openForm()
    pick(PDF())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText('Document type')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upload document' })).toHaveFocus())
    expect(server.uploads).toEqual([])
    // Opening it again starts with no file.
    openForm()
    expect(selectedFile()).not.toHaveTextContent(/Selected:/)
  })

  it('opens the form with the file when one is dropped anywhere on the card', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })
    const card = screen.getByRole('region', { name: /^Documents/ })
    const dataTransfer = { files: [PDF()], types: ['Files'] }

    fireEvent.dragEnter(card, { dataTransfer })
    expect(screen.getByText('Drop to upload')).toBeInTheDocument()
    fireEvent.drop(card, { dataTransfer })

    expect(screen.queryByText('Drop to upload')).not.toBeInTheDocument()
    expect(selectedFile()).toHaveTextContent(/^Selected: rx_northside\.pdf/)
    // The same validation and the same upload as the form's own picker.
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    await screen.findByRole('link', { name: 'rx_northside.pdf' })
    expect(server.uploads).toHaveLength(1)
  })

  it('ignores a drag that carries no file', async () => {
    fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    fireEvent.dragEnter(screen.getByRole('region', { name: /^Documents/ }), {
      dataTransfer: { files: [], types: ['text/plain'] },
    })

    expect(screen.queryByText('Drop to upload')).not.toBeInTheDocument()
  })

  it('offers each document’s original in a new tab from the last cell', async () => {
    fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    const open = within(rowOf('labs_1020.pdf')).getByRole('link', { name: 'Open the original of labs_1020.pdf in a new tab' })
    expect(open).toHaveAttribute('href', '/api/documents/1/file')
    expect(open).toHaveAttribute('target', '_blank')
  })

  it('leaves the date out when nobody gives one', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    openForm()
    pick(PDF())
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    await screen.findByRole('link', { name: 'rx_northside.pdf' })
    expect(server.uploads[0]).toMatchObject({ doc_type: 'unknown', document_date: 'null' })
  })

  it.each([
    ['no file', null, 'Choose a PDF, PNG or JPG file to upload.'],
    ['an empty file', new File([], 'blank.pdf'), 'blank.pdf is empty.'],
    ['a file over 10 MB', new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], 'big.pdf'), 'big.pdf is larger than 10 MB.'],
  ])('refuses %s before sending anything', async (_case, file, message) => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    openForm()
    if (file) pick(file)
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByLabelText(/^File/)).toHaveAttribute('aria-invalid', 'true')
    expect(server.uploads).toEqual([])
  })

  it.each([
    [Response.json({ detail: 'scan.pdf is not a PDF, PNG or JPG file.' }, { status: 422 }), 'scan.pdf is not a PDF, PNG or JPG file.'],
    [
      Response.json({ detail: 'You have uploaded 50 documents in the last 24 hours, the most allowed. Try again later.' }, { status: 429 }),
      'You have uploaded 50 documents in the last 24 hours, the most allowed. Try again later.',
    ],
    [new Response('<html>413 Request Entity Too Large</html>', { status: 413, statusText: 'Request Entity Too Large' }), 'rx_northside.pdf is larger than 10 MB.'],
  ])('shows the reason the server refused the upload (%#)', async (answer, message) => {
    fakeServer({ uploadAnswer: answer })
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })

    openForm()
    pick(PDF())
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'rx_northside.pdf' })).not.toBeInTheDocument()
  })

  it('reloads the list while a document is moving, and stops once none is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const server = fakeServer({ documents: [doc(1, 'clinic_note.pdf', { status: 'queued' })] })
    // Each reload moves the document one step: Queued, Reading, Done.
    const steps: PatientDocument['status'][] = ['reading', 'done']
    server.state.afterPoll = (list) => {
      const next = steps.shift()
      if (next) Object.assign(list[0], { status: next, fact_count: next === 'done' ? 3 : 0 })
    }
    openDocuments()

    await waitFor(() => expect(within(rowOf('clinic_note.pdf')).getByText('Queued')).toBeInTheDocument())
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await waitFor(() => expect(within(rowOf('clinic_note.pdf')).getByText('Reading')).toBeInTheDocument())
    expect(within(rowOf('clinic_note.pdf')).getByText('Detecting…')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    await waitFor(() => expect(within(rowOf('clinic_note.pdf')).getByText('Done · 3 facts')).toBeInTheDocument())
    expect(screen.getByText('clinic_note.pdf is read: 3 facts to review.')).toHaveAttribute('role', 'status')

    const loads = () => server.calls.filter((call) => call === `GET /api/patients/${PATIENT}/documents`).length
    const settled = loads()
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3))
    expect(loads()).toBe(settled)
  })

  it('readies the upload form for a new copy of a failed document', async () => {
    const server = fakeServer({
      documents: [
        doc(1, 'scan_rx.jpg', {
          mime_type: 'image/jpeg',
          doc_type: 'prescription',
          document_date: '2026-11-02',
          status: 'failed',
          failure_reason: 'scan_rx.jpg could not be read. Upload a copy that opens.',
        }),
      ],
    })
    openDocuments()

    fireEvent.click(await screen.findByRole('button', { name: 'Upload a new copy of scan_rx.jpg' }))

    // Focus goes to the file picker, which now says what it replaces, with the type and
    // date carried over from the failed document.
    const picker = screen.getByLabelText(/^File/)
    expect(picker).toHaveFocus()
    expect(picker).toHaveAccessibleDescription(/A new copy of scan_rx.jpg/)
    expect(screen.getByLabelText('Document type')).toHaveValue('prescription')
    expect(screen.getByLabelText('Document date (if known)')).toHaveValue('2026-11-02')

    pick(PDF())
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    await screen.findByRole('link', { name: 'rx_northside.pdf' })
    expect(server.uploads).toEqual([
      { file: 'rx_northside.pdf', doc_type: 'prescription', document_date: '2026-11-02' },
    ])
    // The form closes once the new copy is sent, and a plain upload starts blank.
    expect(screen.queryByRole('form', { name: 'Upload a document' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Upload document' }))
    expect(screen.getByLabelText(/^File/)).not.toHaveAccessibleDescription(/A new copy/)
    expect(screen.getByLabelText('Document type')).toHaveValue('unknown')
  })

  it('links a read document with facts to the Facts tab, and no other', async () => {
    fakeServer({
      documents: [
        doc(1, 'labs_1020.pdf', { fact_count: 5 }),
        doc(2, 'blank_form.pdf', { fact_count: 0 }),
        doc(3, 'rx.pdf', { status: 'reading' }),
      ],
    })
    const router = openDocuments()

    const link = await screen.findByRole('link', { name: 'See the 5 facts from labs_1020.pdf on the Facts tab' })
    expect(within(rowOf('labs_1020.pdf')).getByRole('link', { name: /on the Facts tab/ })).toBe(link)
    expect(within(rowOf('blank_form.pdf')).queryByRole('link', { name: /on the Facts tab/ })).toBeNull()
    expect(within(rowOf('rx.pdf')).queryByRole('link', { name: /on the Facts tab/ })).toBeNull()

    fireEvent.click(link)
    await expectPath(router, `/patients/${PATIENT}/facts`)
  })

  it('says what reading does, step by step', async () => {
    fakeServer()
    openDocuments()

    const card = await screen.findByRole('region', { name: 'What reading does' })
    const titles = within(card)
      .getAllByRole('listitem')
      .map((step) => step.querySelector('.reading-steps__title')?.textContent)
    expect(titles).toEqual(['Text read', 'Facts found', 'Checked in code', 'Conflicts checked', 'Waits for a clinician'])
    expect(within(card).getByText(/All or nothing/)).toBeInTheDocument()
  })

  it('says so when the patient has no documents yet, and how to add one', async () => {
    fakeServer({ documents: [] })
    openDocuments()

    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
    expect(screen.getByText(/Upload the first one with Upload document, or drop a file on this card/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    // The form takes the message's place.
    fireEvent.click(screen.getByRole('button', { name: 'Upload document' }))
    expect(screen.queryByText('No documents yet')).not.toBeInTheDocument()
  })

  it('keeps admins out of the workspace', async () => {
    const server = fakeServer({ role: 'admin' })
    openDocuments()

    await waitFor(() => expect(server.calls).toContain('GET /api/auth/me'))
    expect(screen.queryByRole('button', { name: 'Upload document' })).not.toBeInTheDocument()
    expect(server.calls).not.toContain(`GET /api/patients/${PATIENT}/documents`)
  })
})

function concern(id: number, overrides: Partial<Concern> = {}): Concern {
  return {
    id, fact_id: 12, document_id: 1, fact_name: 'metformin', document_filename: 'labs_1020.pdf',
    doc_type: 'lab_report', message: 'I take 850 mg, not 500.', created_at: '2026-12-04T09:00:00Z',
    status: 'open', answer: null, answered_by_name: null, answered_at: null, ...overrides,
  }
}

describe("the Documents tab's patient concerns", () => {
  it('shows nothing when the patient has no open concern', async () => {
    fakeServer()
    openDocuments()
    await screen.findByRole('link', { name: 'labs_1020.pdf' })
    expect(screen.queryByRole('region', { name: 'Patient concerns' })).toBeNull()
  })

  it('lists each open concern with a link to its fact, and answering removes it', async () => {
    const server = fakeServer({ concerns: [
      concern(1),
      concern(2, { fact_id: null, fact_name: null, message: 'This is not my document.' }),
    ] })
    openDocuments()

    const panel = await screen.findByRole('region', { name: 'Patient concerns' })
    const [first, second] = within(panel).getAllByRole('article')
    expect(first).toHaveTextContent('About metformin')
    expect(first).toHaveTextContent('I take 850 mg, not 500.')
    expect(first).toHaveTextContent('Sent 4 Dec 2026')
    expect(within(first).getByRole('link', { name: 'See metformin on the Facts tab' }))
      .toHaveAttribute('href', `/patients/${PATIENT}/facts?fact=12`)
    expect(second).toHaveTextContent('About Lab report labs_1020.pdf')

    fireEvent.change(within(first).getByRole('textbox', { name: /Answer for the patient/ }), {
      target: { value: 'Thanks; we corrected it to 850 mg.' },
    })
    fireEvent.click(within(first).getByRole('button', { name: 'Answer' }))

    await waitFor(() => expect(within(panel).getAllByRole('article')).toHaveLength(1))
    expect(screen.getByText('Your answer is sent. The patient reads it in Messages.')).toBeInTheDocument()
    await waitFor(() => expect(within(panel).getByRole('heading', { name: /This is not my document|About Lab report/ })).toHaveFocus())
    expect(server.calls).toContain('POST /api/concerns/1/answer')
    expect(server.bodies).toContainEqual({ answer: 'Thanks; we corrected it to 850 mg.' })
  })

  it('asks for words before sending a blank answer', async () => {
    const server = fakeServer({ concerns: [concern(1)] })
    openDocuments()
    const panel = await screen.findByRole('region', { name: 'Patient concerns' })

    fireEvent.click(within(panel).getByRole('button', { name: 'Answer' }))

    expect(await within(panel).findByText('Write an answer for the patient.')).toBeInTheDocument()
    expect(server.calls).not.toContain('POST /api/concerns/1/answer')
  })

  it("shows markup in a patient's message as text", async () => {
    fakeServer({ concerns: [concern(1, { message: '<img src=x onerror=alert(1)>' })] })
    openDocuments()
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(document.querySelector('.patient-concerns img')).toBeNull()
  })
})

describe('hiding a document from the patient', () => {
  it('needs a reason, then shows who hid it and why; showing clears that', async () => {
    const server = fakeServer()
    openDocuments()
    const row = await waitFor(() => rowOf('labs_1020.pdf'))

    fireEvent.click(within(row).getByRole('button', { name: 'Hide labs_1020.pdf from the patient' }))
    const dialog = screen.getByRole('dialog', { name: 'Hide labs_1020.pdf from the patient?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide from patient' }))
    expect(within(dialog).getByText('Write why the patient should not see this document.')).toBeInTheDocument()
    expect(server.calls.some((c) => c.includes('portal-visibility'))).toBe(false)

    fireEvent.change(within(dialog).getByRole('textbox', { name: /Why/ }), { target: { value: 'Filed under the wrong patient.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide from patient' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const hidden = rowOf('labs_1020.pdf')
    expect(hidden).toHaveTextContent('Hidden from patient')
    expect(hidden).toHaveTextContent('By Nkem Okafor on 5 Dec 2026: Filed under the wrong patient.')
    expect(screen.getByText('labs_1020.pdf is hidden from the patient.')).toBeInTheDocument()
    expect(server.bodies).toContainEqual({ hidden: true, reason: 'Filed under the wrong patient.' })

    fireEvent.click(within(hidden).getByRole('button', { name: 'Show labs_1020.pdf to the patient' }))
    await waitFor(() => expect(rowOf('labs_1020.pdf')).not.toHaveTextContent('Hidden from patient'))
    expect(server.bodies).toContainEqual({ hidden: false })
  })
})
