import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Conflict, ConflictsView, FactValues, ReviewFact, Role } from '../api/client'
import { formatDateTime } from '../format'
import { routes } from '../routes'
import { answerWorkspace } from './workspace.testing'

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
 * action's answer, and `reload` the answer to every later load of the list. */
function fakeServer(options: { role?: Role; view?: Partial<ConflictsView> | Response } = {}) {
  const view = options.view instanceof Response ? null : { conflicts: conflicts(), unnormalized_count: 0, ...options.view }
  const calls: { call: string; body?: { note: string | null } }[] = []
  const state: { answer: (() => Response) | null; reload: (() => Response) | null } = { answer: null, reload: null }

  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ call: `${method} ${url}`, body })
    const heading = answerWorkspace(url)
    if (heading) return heading
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: options.role ?? 'clinician' })
    }
    if (url === '/api/patients/5/conflicts') {
      if (state.reload) return state.reload()
      return options.view instanceof Response ? options.view : Response.json(view)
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
  return { calls, state, view }
}

function openConflicts() {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/patients/5/conflicts'] })} />)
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
  it('shows each conflict with its severity, rule, status, reasons and both sources side by side', async () => {
    fakeServer()
    openConflicts()

    const c2 = await card('penicillin and Amoxil')
    expect(screen.getByRole('link', { name: 'Possible conflicts' })).toHaveAttribute('aria-current', 'page')
    expect(within(c2).getByText('High risk')).toHaveClass('status-label--risk')
    expect(within(c2).getByText('Allergy and medication')).toBeInTheDocument()
    expect(within(c2).getByText('C2')).toBeInTheDocument()
    expect(within(c2).getByText('Open')).toBeInTheDocument()
    expect(within(c2).getByText('amoxicillin is in the penicillins class, listed as an allergy.')).toBeInTheDocument()

    // Each source: its provenance, its quote marked on its page, and a link to the original.
    const discharge = within(c2).getByRole('region', { name: 'discharge_lakeview.pdf · page 2' })
    expect(await within(discharge).findByText('Allergies: Penicillin (rash).')).toHaveAttribute('aria-current', 'true')
    expect(within(discharge).getByRole('link', { name: 'Open the original, page 2' }))
      .toHaveAttribute('href', '/api/documents/1/file#page=2')
    expect(within(c2).getByText('Allergy: penicillin (rash)')).toBeInTheDocument()
    expect(within(c2).getByText('Compared by class penicillins.')).toBeInTheDocument()

    const prescription = within(c2).getByRole('region', { name: 'prescription_oct.pdf · page 1' })
    expect(await within(prescription).findByText('Amoxil 500 mg PO TID x 7 days')).toHaveAttribute('aria-current', 'true')
    expect(within(prescription).getByRole('link', { name: 'Open the original, page 1' }))
      .toHaveAttribute('href', '/api/documents/2/file#page=1')
    expect(within(c2).getByText('Compared by generic name amoxicillin, class penicillins.')).toBeInTheDocument()
    // The quote viewer here has no page controls.
    expect(within(c2).queryByRole('group', { name: 'Pages' })).not.toBeInTheDocument()
    expect(within(c2).queryByRole('button', { name: /^(Previous|Next) page$/ })).not.toBeInTheDocument()
  })

  it('lists open high-risk conflicts first, then the other open ones; the decided under their filter', async () => {
    const all = conflicts()
    const c5: Conflict = {
      ...all[0], id: 14, rule: 'C5', reasons: ['The AI found the two notes disagree.'],
      facts: [
        fact(6, { kind: 'diagnosis', name: 'asthma' }, 'History of asthma', DISCHARGE),
        fact(7, { kind: 'diagnosis', name: 'no asthma' }, 'No history of asthma', PRESCRIPTION),
      ],
    }
    // The backend's order: open ones newest first, then decided.
    fakeServer({ view: { conflicts: [all[1], c5, all[0], all[2]] } })
    openConflicts()

    await card('potassium')
    const subjects = () => screen.getAllByRole('heading', { level: 2 })
      .filter((heading) => heading.hasAttribute('tabindex'))
      .map((heading) => heading.textContent)
    expect(subjects()).toEqual(['penicillin and Amoxil', 'asthma and no asthma', 'potassium'])
    expect(within(await card('asthma and no asthma')).getByText('Check')).toHaveClass('status-label--caution')
    expect(within(await card('potassium')).getByText('Missing info')).toHaveClass('status-label--neutral')

    await resolvedCard('metformin')
    expect(subjects()).toEqual(['metformin'])
  })

  it('marks the fields that differ between the two sources, in words too', async () => {
    fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')

    fireEvent.click(within(c1).getByRole('button', { name: 'Show details: metformin' }))

    const [discharge, prescription] = within(c1).getAllByRole('table')
    const dose = within(discharge).getByRole('row', { name: /Dose/ })
    expect(dose).toHaveTextContent('500 mg (differs from the other source)')
    expect(within(dose).getByRole('cell')).toHaveClass('conflict-fields__differs')
    expect(within(prescription).getByRole('row', { name: /Dose/ })).toHaveTextContent('1000 mg (differs from the other source)')
    // Fields both leave out are the same, so not marked.
    const route = within(discharge).getByRole('row', { name: /Route/ })
    expect(route).toHaveTextContent('Not stated')
    expect(within(route).getByRole('cell')).not.toHaveClass('conflict-fields__differs')
    expect(within(c1).getByRole('button', { name: 'Hide details: metformin' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('shows a corrected source with the clinician’s value, marked, beside its original quote', async () => {
    const view = { conflicts: conflicts() }
    const corrected = view.conflicts[2].facts[1]
    corrected.status = 'corrected'
    corrected.current = { ...corrected.current, dose: 750 }
    fakeServer({ view })
    openConflicts()

    const c1 = await resolvedCard('metformin')
    // A decided conflict is closed, so open it to see its sources.
    fireEvent.click(within(c1).getByRole('button', { name: 'Show details: metformin' }))

    const prescription = within(c1).getByRole('region', { name: 'prescription_oct.pdf · page 1' })
    expect(await within(prescription).findByText('Metformin ER 1000 mg')).toBeInTheDocument()
    expect(within(c1).getByText('Medication: Metformin 750 mg (corrected by a clinician)')).toBeInTheDocument()
    expect(within(c1).getByText('Medication: metformin 500 mg')).toBeInTheDocument()
  })

  it('shows a missing-information conflict with its one fact', async () => {
    fakeServer()
    openConflicts()

    const c4 = await card('potassium')
    expect(within(c4).getByText('Missing info')).toBeInTheDocument()
    expect(within(c4).getAllByRole('link')).toHaveLength(1)
    expect(within(c4).getByText('Lab result: potassium 4.3 (no unit)')).toBeInTheDocument()
    expect(within(c4).getByRole('row', { name: /Result/ })).toHaveTextContent('4.3 no unit')
  })

  it('collapses a decided conflict to one line, with who decided, when, and their note as plain text', async () => {
    fakeServer()
    openConflicts()

    const c1 = await resolvedCard('metformin')
    expect(within(c1).getByText('Resolved')).toHaveClass('status-label--human')
    expect(within(c1).getByText(`Resolved by P. Nair, ${formatDateTime(DECIDED_AT)}`)).toBeInTheDocument()
    expect(within(c1).getByText(`With note: ${RESOLVED_NOTE}`)).toBeInTheDocument()
    expect(c1.querySelector('b')).toBeNull()
    // Collapsed: no sources and no decision form, only Show and Reopen.
    expect(within(c1).queryByRole('table')).not.toBeInTheDocument()
    expect(within(c1).queryByLabelText(/Note/)).not.toBeInTheDocument()
    expect(within(c1).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
      .toEqual(['Reopen: metformin', 'Show details: metformin'])

    fireEvent.click(within(c1).getByRole('button', { name: 'Show details: metformin' }))
    expect(within(c1).getByText('The dose differs: 500 mg and 1000 mg.')).toBeInTheDocument()
  })

  it('shows a source’s quote and reasons as plain text, never as markup', async () => {
    // The quote is the model's copy of an uploaded file, so markup in it is shown, not
    // run (RT8CP2). The reasons name the facts, so they carry it too.
    const view = { conflicts: conflicts().slice(1, 2) }
    view.conflicts[0].facts[0].extracted.quote = 'Potassium <img src=x onerror=alert(1)>4.3'
    view.conflicts[0].reasons = ['The <b>potassium</b> result has no unit.']
    fakeServer({ view })
    openConflicts()

    const c4 = await card('potassium')
    expect(await within(c4).findByText('Potassium <img src=x onerror=alert(1)>4.3')).toBeInTheDocument()
    expect(within(c4).getByText('The <b>potassium</b> result has no unit.')).toBeInTheDocument()
    expect(c4.querySelector('img, b')).toBeNull()
  })

  it('counts the conflicts by status in the filter, and shows one status at a time', async () => {
    fakeServer()
    openConflicts()

    await card('potassium')
    expect(screen.getByRole('button', { name: 'Open 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Resolved 1' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region', { name: 'metformin' })).not.toBeInTheDocument()

    await show('Dismissed')
    expect(screen.getByText('No dismissed conflicts')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'potassium' })).not.toBeInTheDocument()
  })

  it('warns when drug names are still waiting for a generic name', async () => {
    fakeServer({ view: { unnormalized_count: 2 } })
    openConflicts()

    expect(await screen.findByText(/2 drug names are not normalized yet/)).toBeInTheDocument()
  })

  it('says so when there is no conflict, and when the rules run again', async () => {
    fakeServer({ view: { conflicts: [] } })
    openConflicts()

    expect(await screen.findByText('No possible conflicts')).toBeInTheDocument()
    expect(screen.getByText(/The rules run again after each document is read/)).toBeInTheDocument()
    expect(screen.queryByText(/not normalized/)).not.toBeInTheDocument()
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
  it('resolves with the note, announces it and moves focus to the next open conflict', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const c2 = await card('penicillin and Amoxil')

    fireEvent.change(within(c2).getByLabelText(/Note/), { target: { value: 'Confirmed with Dr Lee: switched to azithromycin.' } })
    fireEvent.click(within(c2).getByRole('button', { name: 'Mark resolved: penicillin and Amoxil' }))

    expect(await within(c2).findByText('Resolved')).toBeInTheDocument()
    expect(calls).toContainEqual({ call: 'POST /api/conflicts/11/resolve', body: { note: 'Confirmed with Dr Lee: switched to azithromycin.' } })
    expect(within(c2).queryByLabelText(/Note/)).not.toBeInTheDocument()
    expect(screen.getByText('Resolved: penicillin and Amoxil.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'potassium' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Open 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resolved 2' })).toBeInTheDocument()
  })

  it('loads the heading again after a decision and after a reopening, so its counts follow', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const headingLoads = () => calls.filter((c) => c.call === 'GET /api/patients/5').length
    const c2 = await card('penicillin and Amoxil')
    const before = headingLoads()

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

  it('dismisses with the note, and focus goes back to the first conflict still open', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const c4 = await card('potassium')

    fireEvent.change(within(c4).getByLabelText(/Note/), { target: { value: 'Unit is on page 2.' } })
    fireEvent.click(within(c4).getByRole('button', { name: 'Dismiss: potassium' }))

    expect(await within(c4).findByText('Dismissed')).toBeInTheDocument()
    expect(calls).toContainEqual({ call: 'POST /api/conflicts/12/dismiss', body: { note: 'Unit is on page 2.' } })
    expect(within(c4).getByText(/^Dismissed by P\. Nair/)).toBeInTheDocument()
    expect(within(c4).getByText('With note: Unit is on page 2.')).toBeInTheDocument()
    expect(screen.getByText('Dismissed: potassium.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'penicillin and Amoxil' })).toHaveFocus())
  })

  it('keeps focus on the conflict decided when none is left open', async () => {
    fakeServer({ view: { conflicts: conflicts().slice(1) } })
    openConflicts()
    const c4 = await card('potassium')

    fireEvent.change(within(c4).getByLabelText(/Note/), { target: { value: 'Unit is on page 2.' } })
    fireEvent.click(within(c4).getByRole('button', { name: 'Dismiss: potassium' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: 'potassium' })).toHaveFocus())
  })

  it.each([
    ['Mark resolved', 'resolve'],
    ['Dismiss', 'dismiss'],
  ])('shows why %s without a note is refused on the note, with focus there', async (button, action) => {
    const { calls } = fakeServer()
    openConflicts()
    const c2 = await card('penicillin and Amoxil')

    const note = within(c2).getByLabelText(/Note/)
    expect(note).toBeRequired()
    expect(note).toHaveAccessibleDescription(expect.stringContaining('Say what you confirmed, or why this is not a conflict.'))
    fireEvent.change(note, { target: { value: '   ' } })
    fireEvent.click(within(c2).getByRole('button', { name: `${button}: penicillin and Amoxil` }))

    await waitFor(() => expect(note).toHaveAccessibleDescription(expect.stringContaining(NOTE_REQUIRED[action])))
    expect(calls).toContainEqual({ call: `POST /api/conflicts/11/${action}`, body: { note: '   ' } })
    expect(note).toHaveAttribute('aria-invalid', 'true')
    expect(note).toHaveFocus()
    expect(within(c2).getByText('Open')).toBeInTheDocument()
  })

  it('reloads and says so when another clinician decided first', async () => {
    const { state, view } = fakeServer()
    openConflicts()
    const c2 = await card('penicillin and Amoxil')
    state.answer = () => {
      Object.assign(view!.conflicts[0], {
        status: 'dismissed',
        decision: { decided_by: 3, decider_name: 'Sam Ortiz', decided_at: DECIDED_AT, note: 'Not the same course.' },
        history: [{ action: 'conflict.dismissed', actor_name: 'Sam Ortiz', at: DECIDED_AT, note: 'Not the same course.' }],
      })
      return Response.json({ detail: 'This conflict was already dismissed.' }, { status: 409 })
    }

    fireEvent.click(within(c2).getByRole('button', { name: 'Dismiss: penicillin and Amoxil' }))

    expect(await within(c2).findByRole('alert')).toHaveTextContent('This conflict was already dismissed.')
    expect(await within(c2).findByText(/^Dismissed by S\. Ortiz/)).toBeInTheDocument()
    expect(within(c2).queryByLabelText(/Note/)).not.toBeInTheDocument()
    expect(within(c2).getByRole('button', { name: 'Reopen: penicillin and Amoxil' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'penicillin and Amoxil' })).toHaveFocus())
  })

  it('shows the server’s message when the reload after another clinician’s decision fails', async () => {
    const { state } = fakeServer()
    openConflicts()
    const c2 = await card('penicillin and Amoxil')
    state.answer = () => Response.json({ detail: 'This conflict was already dismissed.' }, { status: 409 })
    state.reload = () => Response.json({ detail: 'The database is not answering.' }, { status: 503 })

    fireEvent.click(within(c2).getByRole('button', { name: 'Dismiss: penicillin and Amoxil' }))

    // The list on screen is out of date and the new one did not come, so none is shown.
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is not answering.')
    expect(screen.queryByRole('region', { name: 'penicillin and Amoxil' })).not.toBeInTheDocument()
  })

  it('shows any other refusal above the buttons, with focus on the button pressed', async () => {
    const { state } = fakeServer()
    openConflicts()
    const c4 = await card('potassium')
    state.answer = () => Response.json({ detail: 'The server had a problem.' }, { status: 500 })

    const dismiss = within(c4).getByRole('button', { name: 'Dismiss: potassium' })
    fireEvent.click(dismiss)

    expect(await within(c4).findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(dismiss).toHaveFocus()
    expect(within(c4).getByText('Open')).toBeInTheDocument()
  })

  it('gives a nurse no decisions, and says who decides', async () => {
    fakeServer({ role: 'nurse' })
    openConflicts()

    await card('penicillin and Amoxil')
    expect(screen.queryByLabelText(/Note/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Mark resolved|Dismiss|Reopen):/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Only a clinician can resolve, dismiss or reopen a conflict\./)).toBeInTheDocument()
  })
})

describe('reopening a decided conflict', () => {
  it('opens a required note field with focus there, and Cancel returns focus to Reopen', async () => {
    fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')

    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))

    const note = within(c1).getByLabelText(/Why reopen/)
    expect(note).toBeRequired()
    expect(note).toHaveAccessibleDescription(expect.stringContaining('Say what changed'))
    await waitFor(() => expect(note).toHaveFocus())

    fireEvent.click(within(c1).getByRole('button', { name: 'Cancel' }))

    expect(within(c1).queryByLabelText(/Why reopen/)).not.toBeInTheDocument()
    await waitFor(() => expect(within(c1).getByRole('button', { name: 'Reopen: metformin' })).toHaveFocus())
  })

  it('reopens with the note, announces it, keeps the earlier decision and focuses the heading', async () => {
    const { calls } = fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')

    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))
    fireEvent.change(within(c1).getByLabelText(/Why reopen/), { target: { value: 'New discharge letter says 500 mg.' } })
    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen conflict: metformin' }))

    expect(await within(c1).findByText('Open')).toBeInTheDocument()
    expect(calls).toContainEqual({ call: 'POST /api/conflicts/13/reopen', body: { note: 'New discharge letter says 500 mg.' } })
    expect(screen.getByText('Reopened: metformin.')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'metformin' })).toHaveFocus())
    // Both actions stay in the card's history, newest first, and the decision form is back.
    expect(within(c1).getByText(/^Reopened by P\. Nair/)).toBeInTheDocument()
    expect(within(c1).getByText('With note: New discharge letter says 500 mg.')).toBeInTheDocument()
    fireEvent.click(within(c1).getByRole('button', { name: 'Show history (1 earlier)' }))
    expect(within(c1).getByText(/^Resolved by P\. Nair/)).toBeInTheDocument()
    expect(within(c1).getByText(`With note: ${RESOLVED_NOTE}`)).toBeInTheDocument()
    expect(within(c1).getByLabelText(/^Note/)).toBeInTheDocument()
    expect(within(c1).getByRole('button', { name: 'Mark resolved: metformin' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open 3' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resolved 0' })).toBeInTheDocument()
  })

  it('shows why a reopen without a note is refused on the note, with focus there', async () => {
    fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')

    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))
    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen conflict: metformin' }))

    const note = within(c1).getByLabelText(/Why reopen/)
    await waitFor(() => expect(note).toHaveAccessibleDescription(expect.stringContaining(NOTE_REQUIRED.reopen)))
    expect(note).toHaveAttribute('aria-invalid', 'true')
    expect(note).toHaveFocus()
    expect(within(c1).getByText('Resolved')).toBeInTheDocument()
  })

  it('reloads and says so when another clinician reopened it first', async () => {
    const { state, view } = fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')
    state.answer = () => {
      Object.assign(view!.conflicts[2], { status: 'open', decision: null })
      return Response.json({ detail: 'This conflict is already open.' }, { status: 409 })
    }

    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))
    fireEvent.change(within(c1).getByLabelText(/Why reopen/), { target: { value: 'Look again.' } })
    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen conflict: metformin' }))

    expect(await within(c1).findByRole('alert')).toHaveTextContent('This conflict is already open.')
    expect(await within(c1).findByText('Open')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'metformin' })).toHaveFocus())
  })

  it('shows any other refusal above the buttons, with focus on the button pressed', async () => {
    const { state } = fakeServer()
    openConflicts()
    const c1 = await resolvedCard('metformin')
    state.answer = () => Response.json({ detail: 'The server had a problem.' }, { status: 500 })

    fireEvent.click(within(c1).getByRole('button', { name: 'Reopen: metformin' }))
    fireEvent.change(within(c1).getByLabelText(/Why reopen/), { target: { value: 'Look again.' } })
    const send = within(c1).getByRole('button', { name: 'Reopen conflict: metformin' })
    fireEvent.click(send)

    expect(await within(c1).findByRole('alert')).toHaveTextContent('The server had a problem.')
    expect(send).toHaveFocus()
    expect(within(c1).getByText('Resolved')).toBeInTheDocument()
  })
})
