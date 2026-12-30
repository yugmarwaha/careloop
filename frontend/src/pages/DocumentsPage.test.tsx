import { cleanup, act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_UPLOAD_BYTES, type Concern, type PatientDocument, type Role } from '../api/client'
import { routes } from '../routes'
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
  intercept?: (url: string) => Response | Promise<Response> | undefined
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
    const intercepted = options.intercept?.(url)
    if (intercepted) return intercepted
    let match: RegExpMatchArray | null
    if (url === '/api/auth/me') return Response.json(signedIn(options.role ?? 'nurse'))
    if (url === '/api/patients/5/facts') return Response.json([
      { id: 9, document_id: 1, status: 'pending', current: { kind: 'lab' }, extracted: { page: 1, quote: 'Sodium' } },
    ])
    if (url === '/api/documents/1/pages/1') return Response.json({ text: 'Sodium 139', source: 'pdf_text' })
    if (url === '/api/patients/5/conflicts') return Response.json({ conflicts: [
      { status: 'open', facts: [{ document_id: 1 }] }, { status: 'open', facts: [{ document_id: 3 }] }
    ] })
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

function openDocuments(query = '') {
  const router = createMemoryRouter(routes, { initialEntries: [`/patients/${PATIENT}/documents${query}`] })
  render(<RouterProvider router={router} />)
  return router
}

function rowOf(filename: string): HTMLElement {
  return screen.getByRole('button', { name: filename })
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
  vi.restoreAllMocks()
})

function nextStep() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
}

describe('the Documents tab', () => {
  it('does not substitute another document for a missing link and allows recovery', async () => {
    fakeServer()
    const router = openDocuments('?document=999')
    await screen.findByRole('button', { name: 'labs_1020.pdf' })
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.getByText('This document is unavailable in this chart.')).toBeInTheDocument()
    expect(rowOf('referral_letter.pdf')).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    expect(await screen.findByRole('article', { name: 'referral_letter.pdf' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
  })

  it('returns from a linked upload to the requested document and follows changes to the link', async () => {
    fakeServer()
    const router = openDocuments('?upload=true&document=1')
    fireEvent.click(await screen.findByRole('button', {name: 'Close upload'}))
    expect(await screen.findByRole('article', {name: 'labs_1020.pdf'})).toBeInTheDocument()
    expect(router.state.location.search).toBe('?document=1')
    await act(() => router.navigate('/patients/5/documents?document=999'))
    expect(screen.queryByRole('article')).toBeNull()
    fireEvent.click(rowOf('referral_letter.pdf'))
    expect(router.state.location.search).toBe('?document=2')
    fireEvent.click(screen.getByRole('button', { name: 'Retry referral_letter.pdf' }))
    await waitFor(() => expect(within(rowOf('referral_letter.pdf')).getByText('Queued')).toBeInTheDocument())
    expect(rowOf('referral_letter.pdf')).toHaveAttribute('aria-pressed', 'true')
  })

  it('filters files and links from the highlighted page to that document’s facts and open conflicts', async () => {
    fakeServer()
    openDocuments()
    await screen.findByRole('button', { name: 'labs_1020.pdf' })
    const search = screen.getByRole('searchbox', { name: 'Search documents' })
    fireEvent.change(search, { target: { value: 'lab report' } })
    expect((await screen.findByText('Sodium')).tagName).toBe('MARK')
    expect(screen.getByRole('link', { name: 'View 5 facts' })).toHaveAttribute('href', '/patients/5/facts?document=1')
    expect(screen.getByRole('link', { name: 'Review 1 conflict' })).toHaveAttribute('href', '/patients/5/conflicts?document=1')
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.queryByText('Sodium')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(rowOf('referral_letter.pdf')).toHaveAttribute('aria-pressed', 'true')
  })

  it.each([
    ['before a file is chosen', ''],
    ['after a file is chosen', ''],
    ['when a link opened the form', '?upload=true'],
  ])('closes the upload form on Cancel %s, sending nothing', async (when, query) => {
    // Browsers ignore focus() on a hidden element, and jsdom does not.
    const focus = HTMLElement.prototype.focus
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (!this.closest('[hidden]')) focus.call(this, options)
    })
    const { calls } = fakeServer()
    openDocuments(query)
    if (!query) fireEvent.click(await screen.findByRole('button', { name: 'Upload document' }))
    const form = await screen.findByRole('form', { name: 'Upload a document' })
    if (when.startsWith('after')) {
      fireEvent.change(within(form).getByLabelText(/^File/), {
        target: { files: [new File(['%PDF-1.7'], 'labs.pdf', { type: 'application/pdf' })] },
      })
    }

    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Upload a document' })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upload document' })).toHaveFocus())
    expect(calls.filter((call) => call.startsWith('POST'))).toEqual([])
  })

  it('refuses multiple files and lets the user recheck their selection before uploading', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('button', { name: 'labs_1020.pdf' })
    fireEvent.drop(screen.getByRole('region', { name: /^Documents/ }), {
      dataTransfer: { files: [PDF(), PDF()], types: ['Files'] },
    })
    expect(screen.getByText('Choose one file at a time.')).toBeInTheDocument()
    pick(PDF())
    nextStep()
    expect(screen.getByLabelText('Document type')).toHaveFocus()
    expect(screen.getByRole('form')).toHaveTextContent(TEST_PATIENT.mrn)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(selectedFile()).toHaveTextContent('rx_northside.pdf')
    expect(server.uploads).toEqual([])
  })

  it('shows a failed document’s reason in plain words, with Retry', async () => {
    const server = fakeServer()
    openDocuments()

    const alert = await screen.findByText(/referral_letter.pdf could not be read/)
    expect(alert.closest('[role="alert"]')).toBeInTheDocument()
    expect(within(rowOf('referral_letter.pdf')).getByText('Failed')).toBeInTheDocument()
    const headingLoads = () => server.calls.filter((call) => call === `GET /api/patients/${PATIENT}`).length
    const before = headingLoads()

    fireEvent.click(screen.getByRole('button', { name: 'Retry referral_letter.pdf' }))

    await waitFor(() => expect(within(rowOf('referral_letter.pdf')).getByText('Queued')).toBeInTheDocument())
    expect(server.calls).toContain('POST /api/documents/2/retry')
    await waitFor(() => expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument())
    // The heading loads again, so its Failed documents notice and count follow the Retry.
    await waitFor(() => expect(headingLoads()).toBe(before + 1))
  })

  it('uploads the file with its type and date, and shows it as Queued at once', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('button', { name: 'labs_1020.pdf' })

    openForm()
    // Focus moves into the form, onto the file input.
    expect(screen.getByLabelText(/^File/)).toHaveFocus()
    pick(PDF())
    expect(selectedFile()).toHaveTextContent(/^Selected: rx_northside\.pdf/)
    nextStep()
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'prescription' } })
    fireEvent.change(screen.getByLabelText('Document date (if known)'), { target: { value: '2026-10-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    await screen.findByRole('button', { name: 'rx_northside.pdf' })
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

  it('opens the form with the file when one is dropped anywhere on the card', async () => {
    const server = fakeServer()
    openDocuments()
    await screen.findByRole('button', { name: 'labs_1020.pdf' })
    const card = screen.getByRole('region', { name: /^Documents/ })
    const dataTransfer = { files: [PDF()], types: ['Files'] }

    fireEvent.dragEnter(card, { dataTransfer })
    expect(screen.getByText('Drop to upload')).toBeInTheDocument()
    fireEvent.drop(card, { dataTransfer })

    expect(screen.queryByText('Drop to upload')).not.toBeInTheDocument()
    expect(selectedFile()).toHaveTextContent(/^Selected: rx_northside\.pdf/)
    nextStep()
    // The same validation and the same upload as the form's own picker.
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    await screen.findByRole('button', { name: 'rx_northside.pdf' })
    expect(server.uploads).toHaveLength(1)
  })

  it("refuses invalid files before sending anything", async () => {
    for (const [, file, message] of [
      ['no file', null, 'Choose a PDF, PNG or JPG file to upload.'],
      ['an empty file', new File([], 'blank.pdf'), 'blank.pdf is empty.'],
      ['a file over 10 MB', new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], 'big.pdf'), 'big.pdf is larger than 10 MB.'],
    ] as const) {
      const server = fakeServer()
      openDocuments()
      await screen.findByRole('button', { name: 'labs_1020.pdf' })

      openForm()
      if (file) pick(file)
      nextStep()

      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(screen.getByLabelText(/^File/)).toHaveAttribute('aria-invalid', 'true')
      expect(server.uploads).toEqual([])
      cleanup()
    }
  })

  it("shows the reason the server refused the upload", async () => {
    for (const [answer, message] of [
      [Response.json({ detail: 'scan.pdf is not a PDF, PNG or JPG file.' }, { status: 422 }), 'scan.pdf is not a PDF, PNG or JPG file.'],
      [
        Response.json({ detail: 'You have uploaded 50 documents in the last 24 hours, the most allowed. Try again later.' }, { status: 429 }),
        'You have uploaded 50 documents in the last 24 hours, the most allowed. Try again later.',
      ],
      [new Response('<html>413 Request Entity Too Large</html>', { status: 413, statusText: 'Request Entity Too Large' }), 'rx_northside.pdf is larger than 10 MB.'],
    ] as const) {
      fakeServer({ uploadAnswer: answer })
      openDocuments()
      await screen.findByRole('button', { name: 'labs_1020.pdf' })

      openForm()
      pick(PDF())
      nextStep()
      fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'rx_northside.pdf' })).not.toBeInTheDocument()
      cleanup()
    }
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

  it('drops an ordinary file without inheriting the date of an abandoned replacement', async () => {
    fakeServer({ documents: [
      doc(1, 'scan.pdf', { status: 'failed', doc_type: 'lab_report', document_date: '2026-11-02' }),
      doc(2, 'rx.pdf'),
    ] })
    openDocuments()
    fireEvent.click(await screen.findByRole('button', {name: 'scan.pdf'}))
    fireEvent.click(screen.getByRole('button', {name: 'Upload a new copy of scan.pdf'}))
    fireEvent.click(rowOf('rx.pdf'))
    fireEvent.drop(screen.getByRole('region', { name: /^Documents/ }), {
      dataTransfer: { files: [PDF()], types: ['Files'] },
    })
    nextStep()
    expect(screen.getByLabelText('Document date (if known)')).toHaveValue('')
    expect(screen.getByLabelText('Document type')).toHaveValue('unknown')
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
    pick(PDF())
    nextStep()
    expect(screen.getByLabelText('Document type')).toHaveValue('prescription')
    expect(screen.getByLabelText('Document date (if known)')).toHaveValue('2026-11-02')

    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    await screen.findByRole('button', { name: 'rx_northside.pdf' })
    expect(server.uploads).toEqual([
      { file: 'rx_northside.pdf', doc_type: 'prescription', document_date: '2026-11-02' },
    ])
    // The form closes once the new copy is sent, and a plain upload starts blank.
    expect(screen.queryByRole('form', { name: 'Upload a document' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Upload document' }))
    expect(screen.getByLabelText(/^File/)).not.toHaveAccessibleDescription(/A new copy/)
    pick(PDF())
    nextStep()
    expect(screen.getByLabelText('Document type')).toHaveValue('unknown')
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
  it('opens the correct source across filters and keeps each draft with its own concern', async () => {
    const server = fakeServer({ concerns: [
      concern(1),
      concern(2, { fact_id: null, fact_name: null, document_id: 2,
        document_filename: 'referral_letter.pdf', message: 'This is not my document.' }),
    ] })
    const router = openDocuments()
    const panel = await screen.findByRole('region', { name: 'Patient concerns' })
    const [first, second] = await within(panel).findAllByRole('article')
    expect(first).toHaveTextContent('metformin')
    expect(first).toHaveTextContent('I take 850 mg, not 500.')
    expect(first).toHaveTextContent('4 Dec 2026')
    expect(within(first).getByRole('link', { name: 'See metformin on the Facts tab' }))
      .toHaveAttribute('href', `/patients/${PATIENT}/facts?fact=12`)
    const reply = within(first).getByRole('textbox', { name: /Reply about metformin/ })
    const draft = within(second).getByRole('textbox', { name: /Reply about referral_letter.pdf/ })
    fireEvent.change(draft, { target: { value: 'I will check this file.' } })
    const search = screen.getByRole('searchbox', { name: 'Search documents' })
    fireEvent.change(search, { target: { value: 'referral' } })
    fireEvent.click(within(first).getByRole('button', { name: /labs_1020.pdf/ }))
    await waitFor(() => expect(screen.getByRole('article', { name: 'labs_1020.pdf' })).toHaveFocus())
    expect(search).toHaveValue('')
    expect(router.state.location.search).toBe('?document=1')
    const source = within(first).getByRole('button', { name: /labs_1020.pdf/ })
    source.focus()
    fireEvent.click(source)
    await waitFor(() => expect(screen.getByRole('article', { name: 'labs_1020.pdf' })).toHaveFocus())
    fireEvent.change(reply, { target: { value: '  We corrected it to 850 mg.  ' } })
    fireEvent.click(within(first).getByRole('button', { name: 'Send reply' }))
    await waitFor(() => expect(within(panel).getAllByRole('article')).toHaveLength(1))
    expect(within(panel).getByRole('status')).toHaveFocus()
    expect(within(panel).getByRole('status')).toHaveTextContent('Reply sent to Daniel Reyes in Messages.')
    expect(draft).toHaveValue('I will check this file.')
    expect(server.calls).toContain('POST /api/concerns/1/answer')
    expect(server.bodies).toEqual([{ answer: 'We corrected it to 850 mg.' }])
    fireEvent.click(within(second).getByRole('button', { name: /referral_letter.pdf/ }))
    await waitFor(() => expect(screen.getByRole('article', { name: 'referral_letter.pdf' })).toHaveFocus())
  })

  it('does not claim a hidden file’s reply is visible in Messages', async () => {
    fakeServer({ concerns: [concern(1)], documents: [
      doc(1, 'labs_1020.pdf', { portal_hidden_at: '2026-12-06T10:00:00Z' }),
    ] })
    openDocuments()
    const panel = within(await screen.findByRole('region', { name: 'Patient concerns' }))
    fireEvent.change(await panel.findByRole('textbox'), { target: { value: 'We checked this.' } })
    fireEvent.click(panel.getByRole('button', { name: 'Send reply' }))
    await waitFor(() => expect(panel.getByRole('status')).toHaveFocus())
    expect(panel.getByRole('status')).toHaveTextContent('Reply saved. It will appear in Messages when the document is visible.')
  })

  it('rejects blank replies, keeps refused text and submits once while pending', async () => {
    let release!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { release = resolve })
    let attempts = 0
    const server = fakeServer({ role: 'clinician', concerns: [concern(1)], intercept: url => {
      if (url.endsWith('/answer') && ++attempts === 1) return pending
    } })
    openDocuments()
    const panel = within(await screen.findByRole('region', { name: 'Patient concerns' }))
    const reply = await panel.findByRole('textbox')
    const send = panel.getByRole('button', { name: 'Send reply' })
    expect(reply).toHaveAttribute('maxlength', '1000')
    fireEvent.change(reply, { target: { value: '   ' } })
    fireEvent.click(send)
    expect(reply).toHaveFocus()
    expect(reply).toHaveAttribute('aria-invalid', 'true')
    expect(server.bodies).toHaveLength(0)
    const answer = 'Please check. '.repeat(71) + 'Thanks'
    fireEvent.change(reply, { target: { value: answer } })
    fireEvent.click(send)
    expect(send).toBeDisabled()
    fireEvent.submit(send.closest('form')!)
    expect(attempts).toBe(1)
    release(Response.json({ detail: 'Could not save the reply.' }, { status: 422 }))
    await panel.findByText('Could not save the reply.')
    expect(reply).toHaveValue(answer)
    expect(reply).toHaveFocus()
    fireEvent.click(send)
    await waitFor(() => expect(panel.queryByRole('textbox')).toBeNull())
    expect(server.bodies).toEqual([{ answer }, { answer }])
  })

  it('never substitutes another file for a missing concern source', async () => {
    fakeServer({ concerns: [concern(1, { document_id: 42 })] })
    openDocuments()
    const panel = await screen.findByRole('region', { name: 'Patient concerns' })
    fireEvent.click(await within(panel).findByRole('button', { name: /labs_1020.pdf/ }))
    expect(await screen.findByText('This document is unavailable in this chart.')).toHaveFocus()
    expect(screen.queryByRole('article', { name: 'referral_letter.pdf' })).toBeNull()
  })
})

describe('the patient portal panel in Reader', () => {
  it('confirms hiding and restoring only the selected file, with a private reason', async () => {
    const server = fakeServer()
    openDocuments('?document=1')
    const row = await screen.findByRole('article', { name: 'labs_1020.pdf' })
    const hide = within(row).getByRole('button', { name: 'Hide from patient · labs_1020.pdf' })
    expect(rowOf('labs_1020.pdf')).toHaveAccessibleDescription('Visible to patient')
    fireEvent.click(hide)
    const dialog = within(screen.getByRole('dialog', { name: 'Hide from patient?' }))
    expect(dialog.getByText(/Daniel Reyes/)).toHaveTextContent('SYN-00412')
    const field = dialog.getByRole('textbox', { name: /Reason/ })
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('maxlength', '1000')
    fireEvent.change(field, { target: { value: '   ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Hide from patient' }))
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(server.bodies).toHaveLength(0)
    fireEvent.change(field, { target: { value: 'Filed under the wrong patient.' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Hide from patient' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(row).toHaveTextContent('Hidden from patient')
    expect(row).toHaveTextContent('Staff only · Nkem Okafor · 5 Dec 2026')
    expect(row).toHaveTextContent('Filed under the wrong patient.')
    expect(rowOf('labs_1020.pdf')).toHaveAccessibleDescription('Hidden from patient')
    expect(rowOf('referral_letter.pdf')).toHaveAccessibleDescription('Visible to patient')
    expect(server.bodies).toEqual([{ hidden: true, reason: 'Filed under the wrong patient.' }])
    const show = within(row).getByRole('button', { name: 'Show to patient · labs_1020.pdf' })
    expect(show).toHaveFocus()
    fireEvent.click(show)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(show).toHaveFocus()
    expect(server.bodies).toHaveLength(1)
    fireEvent.click(show)
    const restore = screen.getByRole('dialog', { name: 'Show to patient?' })
    expect(restore).toHaveTextContent('Filed under the wrong patient.')
    fireEvent.click(within(restore).getByRole('button', { name: 'Show to patient' }))
    await waitFor(() => expect(rowOf('labs_1020.pdf')).toHaveAccessibleDescription('Visible to patient'))
    expect(row).not.toHaveTextContent('Filed under the wrong patient.')
    expect(server.bodies[1]).toEqual({ hidden: false })
    expect(screen.getByText(/Restored to the patient portal/)).toBeVisible()
    fireEvent.click(rowOf('referral_letter.pdf'))
    await screen.findByRole('article', { name: 'referral_letter.pdf' })
    expect(screen.queryByText(/Restored to the patient portal/)).toBeNull()
    expect(server.calls.filter(call => call.includes('portal-visibility')))
      .toEqual(Array(2).fill('POST /api/documents/1/portal-visibility'))
  })
})

describe('visibility while Reader refreshes', () => {
  it('does not let an older list response undo a confirmed hide', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const file = doc(1, 'report.pdf', { status: 'reading' })
    let release!: (response: Response) => void
    const pending = new Promise<Response>(resolve => { release = resolve })
    let loads = 0
    fakeServer({ documents: [file], intercept: url => {
      if (url.endsWith('/documents') && ++loads === 2) return pending
    } })
    openDocuments()
    const hide = await screen.findByRole('button', { name: 'Hide from patient · report.pdf' })
    const old = Response.json([file])
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(loads).toBe(2)
    fireEvent.click(hide)
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Checking date.' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Hide from patient' }))
    await screen.findByText('Checking date.')
    await act(async () => { release(old); await pending })
    expect(rowOf('report.pdf')).toHaveAccessibleDescription('Hidden from patient')
  })

  it('does not turn a hide confirmation into a restore if another staff member hides the file', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const file = doc(1, 'report.pdf', { status: 'reading' })
    const server = fakeServer({ documents: [file] })
    openDocuments()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide from patient · report.pdf' }))
    file.portal_hidden_at = '2026-12-06T10:00:00Z'
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('alert')).toHaveTextContent('Portal visibility changed')
    expect(dialog.getByRole('button', { name: 'Hide from patient' })).toBeDisabled()
    expect(server.bodies).toHaveLength(0)
  })

  it('keeps the hidden state after a restore refusal and lets staff retry', async () => {
    let fail = true
    const file = doc(1, 'report.pdf', { portal_hidden_at: '2026-12-06T10:00:00Z',
      portal_hidden_reason: 'Wrong date.', portal_hidden_by_name: 'Jo Smith' })
    fakeServer({ role: 'clinician', documents: [file], intercept: url => {
      if (fail && url.endsWith('/portal-visibility')) return Response.json({ detail: 'Please retry.' }, { status: 422 })
    } })
    openDocuments()
    fireEvent.click(await screen.findByRole('button', { name: 'Show to patient · report.pdf' }))
    const dialog = within(screen.getByRole('dialog'))
    const confirm = dialog.getByRole('button', { name: 'Show to patient' })
    fireEvent.click(confirm)
    await dialog.findByText('Please retry.')
    expect(rowOf('report.pdf')).toHaveAccessibleDescription('Hidden from patient')
    expect(dialog.getByText('Wrong date.')).toBeVisible()
    fail = false
    fireEvent.click(confirm)
    await waitFor(() => expect(rowOf('report.pdf')).toHaveAccessibleDescription('Visible to patient'))
    expect(screen.queryByText('Wrong date.')).toBeNull()
  })
})
