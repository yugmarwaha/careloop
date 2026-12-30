import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Conflict, ConflictsView, FactValues, Patient, ReviewFact, Role } from '../api/client'
import { routes } from '../routes'
import { POLL_MS } from './DocumentsPage'
import { answerWorkspace, TEST_PATIENT } from './workspace.testing'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

type Values = Partial<FactValues> & Pick<FactValues, 'kind' | 'name'>

function fact(
  id: number, values: Values, quote: string, where: { document_id: number; filename: string; page: number },
  extra: Partial<ReviewFact> = {},
): ReviewFact {
  const full = { ...NONE, ...values }
  return {
    id, patient_id: 5, document_id: where.document_id, document_filename: where.filename,
    status: 'pending', problems: [], needs_acknowledgement: false, extracted: { ...full, quote, page: where.page, confidence: 0.9 },
    correction: null, current: full, normalized_name: null, drug_class: null, review: null,
    ...extra,
  }
}

const DISCHARGE = { document_id: 1, filename: 'discharge_lakeview.pdf', page: 2 }
const PRESCRIPTION = { document_id: 2, filename: 'prescription_oct.pdf', page: 1 }
const LABS = { document_id: 3, filename: 'lab_report.pdf', page: 1 }
const DECIDED_AT = '2026-10-18T16:05:00Z'
const RESOLVED_NOTE = 'Dose changed by PCP on 2 Oct; <b>prescription</b> is current.'

/** Patient 5's conflicts, in the backend's order: open ones first. */
function conflicts(): Conflict[] {
  return [
    {
      id: 11, patient_id: 5, rule: 'C2', status: 'open', decision: null, history: [], created_at: '2026-10-20T09:00:00Z',
      reasons: ['amoxicillin is in the penicillins class, listed as an allergy.'],
      facts: [
        fact(1, { kind: 'allergy', name: 'penicillin', reaction: 'rash' }, 'Allergies: Penicillin (rash).', DISCHARGE,
          { drug_class: 'penicillins', normalized_name: 'penicillin' }),
        fact(2, { kind: 'medication', name: 'Amoxil', dose: 500, dose_unit_text: 'mg', frequency: 'TID' },
          'Amoxil 500 mg PO TID x 7 days', PRESCRIPTION, { drug_class: 'penicillins', normalized_name: 'amoxicillin' }),
      ],
    },
    {
      id: 12, patient_id: 5, rule: 'C4', status: 'open', decision: null, history: [], created_at: '2026-10-20T09:00:00Z',
      reasons: ['The potassium result has no unit.'],
      facts: [fact(5, { kind: 'lab_result', name: 'potassium', value: 4.3 }, 'Potassium 4.3', LABS)],
    },
    {
      id: 13, patient_id: 5, rule: 'C1', status: 'resolved', created_at: '2026-10-18T09:00:00Z',
      reasons: ['The dose differs: 500 mg and 1000 mg.'],
      decision: { decided_by: 2, decider_name: 'Priya Nair', decided_at: DECIDED_AT, note: RESOLVED_NOTE },
      history: [{ action: 'conflict.resolved', actor_name: 'Priya Nair', at: DECIDED_AT, note: RESOLVED_NOTE }],
      facts: [
        fact(3, { kind: 'medication', name: 'metformin', dose: 500, dose_unit_text: 'mg' }, 'Metformin 500 mg', DISCHARGE),
        fact(4, { kind: 'medication', name: 'Metformin', dose: 1000, dose_unit_text: 'mg' }, 'Metformin ER 1000 mg', PRESCRIPTION),
      ],
    },
  ]
}

const NOTE_REQUIRED: Record<string, string> = {
  resolve: 'Write what you decided in the note. CareLoop does not pick which document is right.',
  dismiss: 'Write in the note why this is not a real conflict.',
  reopen: 'Write in the note why you are reopening this conflict.',
}
const ACTIONS = {
  resolve: { status: 'resolved', event: 'conflict.resolved' },
  dismiss: { status: 'dismissed', event: 'conflict.dismissed' },
  reopen: { status: 'open', event: 'conflict.reopened' },
} as const

/** A fake conflicts backend for patient 5. Every request is recorded in `calls` with
 * its JSON body. A blank note gets 422, as from the backend; `answer` replaces the next
 * action's answer, and `reload` the answer to every later load of the list. `patient` is
 * what the chart's header loads, which a test can change between polls. */
function fakeServer(options: { role?: Role; view?: Partial<ConflictsView> | Response; patient?: Partial<Patient> | Response; documents?: object[] | Response } = {}) {
  const view = options.view instanceof Response ? null : { conflicts: conflicts(), unnormalized_count: 0, ...options.view }
  const patient = { ...TEST_PATIENT, ...(options.patient instanceof Response ? {} : options.patient) }
  const calls: { call: string; body?: { note: string | null } }[] = []
  const state: { answer: (() => Response) | null; reload: (() => Response | Promise<Response>) | null } = { answer: null, reload: null }

  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ call: `${method} ${url}`, body })
    const heading = answerWorkspace(url, options.patient instanceof Response ? options.patient.clone() : patient)
    if (heading) return heading
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: options.role ?? 'clinician' })
    }
    if (url === '/api/patients/5/conflicts') {
      if (state.reload) return state.reload()
      return options.view instanceof Response ? options.view : Response.json(view)
    }
    if (url === '/api/patients/5/documents') {
      return options.documents instanceof Response ? options.documents.clone() : Response.json(options.documents ?? [
        { id: 1, document_date: '2026-09-02' }, { id: 2, document_date: '2026-10-02' },
      ])
    }
    const page = url.match(/^\/api\/documents\/(\d+)\/pages\/(\d+)$/)
    if (page && view) {
      // The page holds every quote the conflicts cite on it, between two lines of its own.
      const quotes = view.conflicts.flatMap((c) => c.facts)
        .filter((f) => f.document_id === Number(page[1]) && f.extracted.page === Number(page[2]))
        .map((f) => f.extracted.quote)
      const text = ['Lakeview Clinic', ...new Set(quotes), 'Signed, Dr Lee'].join('\n')
      return Response.json({ page: Number(page[2]), text, source: 'pdf_text' })
    }
    const match = url.match(/^\/api\/conflicts\/(\d+)\/(resolve|dismiss|reopen)$/)
    if (match && view) {
      if (state.answer) {
        const answer = state.answer
        state.answer = null
        return answer()
      }
      const action = match[2] as keyof typeof ACTIONS
      if (!body.note?.trim()) return Response.json({ detail: NOTE_REQUIRED[action] }, { status: 422 })
      const found = view.conflicts.find((c) => c.id === Number(match[1]))!
      const at = '2026-11-30T10:00:00Z'
      Object.assign(found, {
        status: ACTIONS[action].status,
        decision: action === 'reopen' ? null : { decided_by: 2, decider_name: 'Priya Nair', decided_at: at, note: body.note },
        history: [...found.history, { action: ACTIONS[action].event, actor_name: 'Priya Nair', at, note: body.note }],
      })
      return Response.json(found)
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  return { calls, state, view, patient }
}

function openConflicts(query = '') {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/conflicts' + query] })} />)
}

async function card(subject: string): Promise<HTMLElement> {
  return screen.findByRole('region', { name: subject })
}

/** Chooses a status in the toolbar's filter, once the list has loaded. */
async function show(status: 'Open' | 'Resolved' | 'Dismissed') {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${status} \\d+$`) }))
}

/** A decided conflict: the Resolved filter, then its row. */
async function resolvedCard(subject: string): Promise<HTMLElement> {
  await show('Resolved')
  return card(subject)
}

describe('the Possible conflicts tab', () => {
  it('says so when there is no conflict, and when the rules run again', async () => {
    fakeServer({ view: { conflicts: [] } })
    openConflicts()

    expect(await screen.findByText('No possible conflicts')).toBeInTheDocument()
    expect(screen.getByText(/The rules run again after each document is read/)).toBeInTheDocument()
    expect(screen.queryByText(/not normalized/)).not.toBeInTheDocument()
  })

  it.each([
    ['with no conflicts', { conflicts: [] }, ''],
    ['with none in the linked document', {}, '?document=99'],
    ['with conflicts listed', {}, ''],
  ])('warns that a conflict may be missing while drug names wait, %s', async (_, view, query) => {
    fakeServer({ view: { ...view, unnormalized_count: 2 } })
    openConflicts(query)
    expect(await screen.findByText(/2 drug names are not normalized yet/)).toBeInTheDocument()
  })

  it.each([
    ['a failed document', { failed_document_count: 1 }, /^1 document could not be read, so a conflict may be missing\./],
    ['documents still being read', { reading_document_count: 2 }, /^2 documents are still being read, so a conflict may be missing\./],
    ['both', { failed_document_count: 1, reading_document_count: 1 },
      /^1 document could not be read and 1 is still being read, so a conflict may be missing\./],
  ])('warns that a conflict may be missing with %s, whether or not any is listed', async (_, patient, words) => {
    for (const view of [{ conflicts: [] }, {}]) {
      fakeServer({ view, patient })
      openConflicts()
      const warning = await screen.findByText(words)
      expect(within(warning).getByRole('link', { name: 'Go to Documents' })).toHaveAttribute('href', '/patients/5/documents')
      cleanup()
    }
  })

  it.each([
    ['counts the documents itself', [{ id: 1, status: 'failed' }, { id: 2, status: 'queued' }, { id: 3, status: 'done' }],
      /^1 document could not be read and 1 is still being read, so a conflict may be missing\./],
    ['says their state is unknown', Response.json({ detail: 'Down.' }, { status: 503 }),
      /^The state of the documents could not be loaded, so a conflict may be missing\./],
  ])('still warns when the chart header cannot load: %s', async (_, documents, words) => {
    fakeServer({ view: { conflicts: [] }, patient: Response.json({ detail: 'Down.' }, { status: 503 }), documents })
    openConflicts()
    expect(await screen.findByText(words)).toBeInTheDocument()
  })

  it('gives no such warning once every document is read', async () => {
    fakeServer({ view: { conflicts: [] } })
    openConflicts()
    await screen.findByText('No possible conflicts')
    await screen.findByText(TEST_PATIENT.mrn)
    expect(screen.queryByText(/may be missing/)).not.toBeInTheDocument()
  })

  describe('while a document is being read', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('lists the conflicts it brings, keeping a note being written', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const all = conflicts()
      const { view, patient } = fakeServer({ view: { conflicts: [all[1]] }, patient: { reading_document_count: 1 } })
      openConflicts()
      await screen.findByText(/1 document is still being read/)
      const open = await card('potassium')
      fireEvent.click(within(open).getByRole('button', { name: /^Conflict resolved/ }))
      fireEvent.change(within(open).getByLabelText(/^Note/), { target: { value: 'Asked the lab' } })

      view!.conflicts = all
      patient.reading_document_count = 0
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

      expect(await card('penicillin and Amoxil')).toBeInTheDocument()
      expect(screen.queryByText(/still being read/)).not.toBeInTheDocument()
      expect(within(await card('potassium')).getByLabelText(/^Note/)).toHaveValue('Asked the lab')
    })

    it('keeps a decision made before a late reload answers', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { state, patient } = fakeServer({ view: { conflicts: [conflicts()[1]] }, patient: { reading_document_count: 1 } })
      openConflicts()
      const open = await card('potassium')
      await screen.findByText(/1 document is still being read/)

      // The first reload was answered by the server before the decision, and arrives after it.
      let answer: (response: Response) => void = () => undefined
      const late = Response.json({ conflicts: [conflicts()[1]], unnormalized_count: 0 })
      state.reload = () => {
        state.reload = null
        return new Promise<Response>((resolve) => { answer = resolve })
      }
      patient.reading_document_count = 0
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      expect(state.reload).toBeNull()

      fireEvent.click(within(open).getByRole('button', { name: /^Conflict resolved/ }))
      fireEvent.change(within(open).getByLabelText(/^Note/), { target: { value: 'Asked the lab' } })
      fireEvent.click(within(open).getByRole('button', { name: /^Mark resolved/ }))
      await screen.findByText('Resolved: potassium.')
      const history: string[] = []
      const watch = new MutationObserver(() => {
        history.push(within(open).queryByRole('button', { name: /^Reopen/ }) ? 'resolved' : 'open')
      })
      watch.observe(document.body, { childList: true, subtree: true })
      await act(async () => {
        answer(late)
        await vi.advanceTimersByTimeAsync(50)
      })
      watch.disconnect()
      expect(within(await card('potassium')).getByRole('button', { name: /^Reopen/ })).toBeInTheDocument()
      expect(history).not.toContain('open')
    })

    it('says when that reload fails, keeps the list, and can try again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { state, patient, view } = fakeServer({ view: { conflicts: [] }, patient: { reading_document_count: 1 } })
      openConflicts()
      await screen.findByText(/1 document is still being read/)

      state.reload = () => Response.json({ detail: 'The server is busy.' }, { status: 503 })
      patient.reading_document_count = 0
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      const alert = await screen.findByText(/This list may be out of date\./)

      state.reload = null
      view!.conflicts = conflicts()
      fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
      expect(await card('potassium')).toBeInTheDocument()
      expect(screen.queryByText(/may be out of date/)).not.toBeInTheDocument()
      // The button pressed is gone, so focus goes to the list and not to the page.
      expect(screen.getByRole('region', { name: 'Possible conflicts' })).toHaveFocus()
    })

    it('ignores a slow first answer that arrives after the reload', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { state, patient } = fakeServer({ patient: { reading_document_count: 1 } })
      let answer: (response: Response) => void = () => undefined
      state.reload = () => {
        state.reload = null
        return new Promise<Response>((resolve) => { answer = resolve })
      }
      openConflicts()
      await screen.findByText(TEST_PATIENT.mrn)
      patient.reading_document_count = 0
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      await card('potassium')
      await act(async () => {
        answer(Response.json({ conflicts: [], unnormalized_count: 0 }))
        await vi.advanceTimersByTimeAsync(50)
      })
      expect(await card('potassium')).toBeInTheDocument()
    })

    describe('and a conflict is decided in the meantime', () => {
      const potassium = conflicts()[1]
      const decidedBy = (decided_by: number): Conflict => ({
        ...potassium, status: 'resolved',
        decision: { decided_by, decider_name: 'Sam Lee', decided_at: DECIDED_AT, note: 'Lab confirmed mmol/L.' },
      })

      /** Opens the tab with one open conflict while two documents are being read. */
      async function reading() {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        const server = fakeServer({ view: { conflicts: [potassium] }, patient: { reading_document_count: 2 } })
        openConflicts()
        await card('potassium')
        await screen.findByText(/2 documents are still being read/)
        /** One more document is read, and the list then holds `list`. */
        const finish = async (...list: Conflict[]) => {
          server.view!.conflicts = list
          server.patient.reading_document_count -= 1
          await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
          await waitFor(() => expect(server.calls.filter((c) => c.call === 'GET /api/patients/5/conflicts').length)
            .toBe(3 - server.patient.reading_document_count))
        }
        return { ...server, finish }
      }

      it('is not listed under a filter it does not match', async () => {
        const { finish } = await reading()
        await show('Dismissed')
        await finish(decidedBy(9))
        expect(screen.queryByRole('region', { name: 'potassium' })).not.toBeInTheDocument()
      })

      it('moves focus from its note to its heading', async () => {
        const { finish } = await reading()
        const open = await card('potassium')
        fireEvent.click(within(open).getByRole('button', { name: /^Conflict resolved/ }))
        within(open).getByLabelText(/^Note/).focus()
        await finish(decidedBy(9))
        await waitFor(() => expect(screen.getByRole('heading', { name: 'potassium' })).toHaveFocus())
      })

      it('drops the message once the conflict is open again', async () => {
        const { finish } = await reading()
        await finish(decidedBy(9))
        expect(await screen.findByText(/has already been decided/)).toBeInTheDocument()
        await finish(potassium)
        await waitFor(() => expect(screen.queryByText(/has already been decided/)).not.toBeInTheDocument())
      })

      it('says nothing when the decision is the reader’s own', async () => {
        const { finish } = await reading()
        await finish(decidedBy(2))
        await within(await card('potassium')).findByRole('button', { name: /^Reopen/ })
        expect(screen.queryByText(/has already been decided/)).not.toBeInTheDocument()
      })
    })

    it('says so when someone else decided a conflict in the meantime', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { patient, view } = fakeServer({ view: { conflicts: [conflicts()[1]] }, patient: { reading_document_count: 1 } })
      openConflicts()
      const open = await card('potassium')
      await screen.findByText(/1 document is still being read/)
      fireEvent.click(within(open).getByRole('button', { name: /^Conflict resolved/ }))
      fireEvent.change(within(open).getByLabelText(/^Note/), { target: { value: 'Asked the lab' } })

      view!.conflicts = [{ ...conflicts()[1], status: 'resolved', history: conflicts()[2].history,
        decision: { ...conflicts()[2].decision!, decided_by: 9 } }]
      patient.reading_document_count = 0
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

      const decided = await card('potassium')
      expect(await within(decided).findByRole('alert')).toHaveTextContent(
        'This conflict has already been decided. A note being written here was not saved.')
    })
  })

  it('shows the server’s message when the conflicts cannot be loaded', async () => {
    fakeServer({ view: Response.json({ detail: 'The database is not answering.' }, { status: 503 }) })
    openConflicts()

    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')

    // Try again loads the list once the backend answers.
    fakeServer()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await card('penicillin and Amoxil')).toBeInTheDocument()
  })
})

describe('deciding a conflict', () => {
  it.each(['bad', '0', '1&document=2', '999'])('does not show unrelated conflicts for document=%s', async (query) => {
    fakeServer()
    openConflicts('?document=' + query)
    const clear = await screen.findByRole('button', { name: 'Show all documents' })
    expect(screen.queryByRole('region', { name: 'penicillin and Amoxil' })).not.toBeInTheDocument()
    fireEvent.click(clear)
    expect(await card('penicillin and Amoxil')).toBeInTheDocument()
  })

  it('opens one linked source, swaps it in the dock and restores the ledger on close', async () => {
    fakeServer()
    openConflicts('?document=1')
    const row = within(await card('penicillin and Amoxil'))
    const ledger = row.getByRole('group', { name: 'Sources' })
    const [latest, earlier] = within(ledger).getAllByRole('button')
    expect(latest).toHaveTextContent('2 Oct 2026')
    expect(latest).toHaveTextContent('Latest')
    expect(earlier).toHaveTextContent('Prior')
    expect(earlier).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(latest)
    expect(latest).toHaveAttribute('aria-pressed', 'true')
    expect(earlier).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(row.getByRole('button', { name: 'Switch to discharge_lakeview.pdf, page 2' }))
    expect(earlier).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(row.getByRole('button', { name: 'Close source' }), { key: 'Escape' })
    expect(earlier).toHaveFocus()
    fireEvent.click(latest)
    fireEvent.click(row.getByRole('button', { name: 'Close source' }))
    expect(latest).toHaveFocus()
    expect(row.queryByRole('complementary')).not.toBeInTheDocument()
    // Something keeps the dock's place, so the ledger does not reflow.
    expect(row.getByText('Select a source to read it here.')).toBeInTheDocument()
  })

  it('requires an explicit decision and clears the previous draft when switching', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const row = within(await card('penicillin and Amoxil'))
    expect(row.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(row.getByRole('button', { name: /Conflict resolved/ }))
    fireEvent.change(row.getByLabelText(/Note/), { target: { value: 'Confirmed' } })
    fireEvent.click(row.getByRole('button', { name: /No conflict/ }))
    expect(row.getByLabelText(/Note/)).toHaveValue('')
    fireEvent.click(row.getByRole('button', { name: 'Cancel' }))
    expect(row.queryByRole('textbox')).not.toBeInTheDocument()
    expect(calls.filter(({ call }) => call.startsWith('POST'))).toEqual([])
  })

  it('loads the heading again after a decision and after a reopening, so its counts follow', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const headingLoads = () => calls.filter((c) => c.call === 'GET /api/patients/5').length
    const c2 = await card('penicillin and Amoxil')
    const before = headingLoads()

    fireEvent.click(within(c2).getByRole('button', { name: /Conflict resolved/ }))
    fireEvent.change(within(c2).getByLabelText(/Note/), { target: { value: 'Switched to azithromycin.' } })
    fireEvent.click(within(c2).getByRole('button', { name: 'Mark resolved: penicillin and Amoxil' }))
    expect(await within(c2).findByText('Resolved')).toBeInTheDocument()
    await waitFor(() => expect(headingLoads()).toBe(before + 1))

    const c1 = await resolvedCard('metformin')
    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))
    fireEvent.change(within(c1).getByLabelText(/Why reopen/), { target: { value: 'New letter.' } })
    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen conflict: metformin' }))
    expect(await within(c1).findByText('Open')).toBeInTheDocument()
    await waitFor(() => expect(headingLoads()).toBe(before + 2))
  })

  it('keeps focus on the conflict decided when none is left open', async () => {
    fakeServer({ view: { conflicts: conflicts().slice(1) } })
    openConflicts()
    const c4 = await card('potassium')

    fireEvent.click(within(c4).getByRole('button', { name: /No conflict/ }))
    fireEvent.change(within(c4).getByLabelText(/Note/), { target: { value: 'Unit is on page 2.' } })
    fireEvent.click(within(c4).getByRole('button', { name: 'Dismiss: potassium' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: 'potassium' })).toHaveFocus())
  })

  it("shows why each decision without a note is refused on the note, with focus there", async () => {
    for (const [button, action] of [
      ['Mark resolved', 'resolve'],
      ['Dismiss', 'dismiss'],
    ] as const) {
      const { calls } = fakeServer()
      openConflicts()
      const c2 = await card('penicillin and Amoxil')

      fireEvent.click(within(c2).getByRole('button', { name: action === 'resolve' ? /Conflict resolved/ : /No conflict/ }))
      const note = within(c2).getByLabelText(/Note/)
      expect(note).toBeRequired()
      expect(note).toHaveAccessibleDescription(expect.stringContaining(action === 'resolve' ? 'What did you confirm?' : 'Why are the records consistent?'))
      fireEvent.change(note, { target: { value: '   ' } })
      fireEvent.click(within(c2).getByRole('button', { name: `${button}: penicillin and Amoxil` }))

      await waitFor(() => expect(note).toHaveAccessibleDescription(expect.stringContaining(NOTE_REQUIRED[action])))
      expect(calls).toContainEqual({ call: `POST /api/conflicts/11/${action}`, body: { note: '   ' } })
      expect(note).toHaveAttribute('aria-invalid', 'true')
      expect(note).toHaveFocus()
      expect(within(c2).getByText('Open')).toBeInTheDocument()
      cleanup()
    }
  })

  it('shows the server’s message when the reload after another clinician’s decision fails', async () => {
    const { state } = fakeServer()
    openConflicts()
    const c2 = await card('penicillin and Amoxil')
    state.answer = () => Response.json({ detail: 'This conflict was already dismissed.' }, { status: 409 })
    state.reload = () => Response.json({ detail: 'The database is not answering.' }, { status: 503 })

    fireEvent.click(within(c2).getByRole('button', { name: /No conflict/ }))
    fireEvent.click(within(c2).getByRole('button', { name: 'Dismiss: penicillin and Amoxil' }))

    // The list on screen is out of date and the new one did not come, so none is shown.
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')
    expect(screen.queryByRole('region', { name: 'penicillin and Amoxil' })).not.toBeInTheDocument()
  })
})
