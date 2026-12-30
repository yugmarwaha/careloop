import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Concern, FactValues, PageText, ReviewFact, Role } from '../api/client'
import type { AuditEvent } from '../components'
import { routes } from '../routes'
import { answerWorkspace, TEST_PATIENT } from './workspace.testing'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

type Values = Partial<FactValues> & Pick<FactValues, 'kind' | 'name'>

function fact(id: number, values: Values, quote: string, extra: Partial<ReviewFact> = {}): ReviewFact {
  const full = { ...NONE, ...values }
  return {
    id, patient_id: 5, document_id: 1, document_filename: 'discharge_lakeview.pdf',
    status: 'pending', problems: [], needs_acknowledgement: false,
    extracted: { ...full, quote, page: 2, confidence: 0.97 },
    correction: null, current: full, normalized_name: null, drug_class: null, review: null,
    ...extra,
  }
}

const PAGE_2 =
  'Allergies: Penicillin (rash).\nDischarge medications:\n1. Metformin 500 mg by mouth twice daily\n2. Atorvastatin 20 mg at night'

function facts(): ReviewFact[] {
  return [
    fact(1, { kind: 'medication', name: 'metformin', dose: 500, dose_unit_text: 'mg', frequency: 'twice daily' },
      'Metformin 500 mg by mouth twice daily', {
        status: 'approved',
        review: { reviewed_by: 2, reviewer_name: 'Priya Nair', reviewed_at: '2026-11-28T16:02:00Z', note: null },
      }),
    fact(2, { kind: 'allergy', name: 'penicillin', reaction: 'rash' }, 'Penicillin (rash)'),
    fact(3, { kind: 'medication', name: 'atorvastatin', dose: 20, dose_unit_text: 'mg', frequency: 'at night' },
      'Atorvastatin 20 mg at night'),
    fact(4, { kind: 'diagnosis', name: 'chronic kidney disease, stage 2' }, 'CKD stage 2, stable', {
      status: 'unverified', problems: ['The quote is not on page 2.'], needs_acknowledgement: true,
    }),
    fact(9, { kind: 'lab_result', name: 'potassium', value: 4.3, value_unit_text: 'mmol/L' }, 'Potassium 4.3 mmol/L', {
      document_id: 7, document_filename: 'labs_1020.pdf',
      extracted: { ...NONE, kind: 'lab_result', name: 'potassium', value: 4.3, value_unit_text: 'mmol/L',
        quote: 'Potassium 4.3 mmol/L', page: 1, confidence: 0.9 },
    }),
  ]
}

const PAGES: Record<string, PageText> = {
  '1:2': { page: 2, text: PAGE_2, source: 'pdf_text' },
  '7:1': { page: 1, text: '<b>Potassium</b> 4.3 mmol/L', source: 'transcription' },
}

/** A fake fact-review backend for patient 5. Every request is recorded in `calls`, with
 * its JSON body; `refuse` answers the next decision with that response instead. `audit`
 * is the patient's audit log, newest first. */
function fakeServer(options: {
  role?: Role
  facts?: ReviewFact[] | Response
  audit?: AuditEvent[]
  /** The patient's open concerns from their portal. */
  concerns?: Concern[]
} = {}) {
  const stored = options.facts instanceof Response ? [] : (options.facts ?? facts())
  const calls: { call: string; body?: unknown }[] = []
  const state: { refuse: Response | null; factsFail: Response | null } = {
    refuse: null, factsFail: options.facts instanceof Response ? options.facts : null,
  }

  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ call: `${method} ${url}`, body })
    const heading = answerWorkspace(url)
    if (heading) return heading
    let match: RegExpMatchArray | null
    if (url === '/api/auth/me') {
      return Response.json({ id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: options.role ?? 'clinician' })
    }
    if (url === '/api/patients/5/documents') return Response.json([{ id: 7, patient_id: 5, document_date: '2026-10-02' }])
    if (url === '/api/patients/5/search') return Response.json([])
    if (url === '/api/patients/5/facts') {
      return state.factsFail ?? Response.json(stored)
    }
    if (url.startsWith('/api/patients/5/audit')) return Response.json(options.audit ?? [])
    if (url === '/api/patients/5/concerns?status=open') return Response.json(options.concerns ?? [])
    if ((match = url.match(/^\/api\/documents\/(\d+)\/pages\/(\d+)$/))) {
      const page = PAGES[`${match[1]}:${match[2]}`]
      return page ? Response.json(page) : Response.json({ detail: 'This page has no text to show.' }, { status: 404 })
    }
    if ((match = url.match(/^\/api\/facts\/(\d+)\/(approve|correct|reject|reopen)$/))) {
      if (state.refuse) return state.refuse
      const found = stored.find((f) => f.id === Number(match![1]))!
      const review = { reviewed_by: 2, reviewer_name: 'Priya Nair', reviewed_at: '2026-11-29T10:00:00Z', note: body.note }
      if (match[2] === 'approve') Object.assign(found, { status: 'approved', correction: null, current: found.extracted, review })
      if (match[2] === 'reject') Object.assign(found, { status: 'rejected', review })
      if (match[2] === 'correct') {
        Object.assign(found, { status: 'corrected', correction: { values: body.values, note: body.note }, current: body.values, review })
      }
      if (match[2] === 'reopen') {
        Object.assign(found, {
          status: found.problems.length > 0 ? 'unverified' : 'pending', correction: null, current: found.extracted, review: null,
        })
      }
      return Response.json(found)
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  return { calls, state, stored }
}

function openFacts(path = '/patients/5/facts') {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

/** A fact's card, named by its value in words. */
function cardFor(name: string): Promise<HTMLElement> {
  return screen.findByRole('article', { name })
}

/** The card's value, which is the button that selects it. */
function selectButton(card: HTMLElement): HTMLElement {
  return within(within(card).getByRole('heading')).getByRole('button')
}

/** The review bar, which acts on the selected fact. */
function bar(name: string): HTMLElement {
  return screen.getByRole('group', { name: `Review ${name}` })
}

async function select(name: string): Promise<HTMLElement> {
  const card = await cardFor(name)
  fireEvent.click(selectButton(card))
  return card
}

const posts = (calls: { call: string }[]) => calls.filter((c) => c.call.startsWith('POST'))

beforeEach(() => {
  window.localStorage.clear()
  // Most tests read every fact; the list opens on Waiting only without a stored choice
  // (decision ymarwaha/034), which its own test covers.
  window.sessionStorage.setItem('careloop.factFilter', 'all')
})

function inspector() {
  return screen.getByRole('region', { name: 'Fact inspector' })
}

describe('the Facts tab', () => {
  it.each(['fact=999', 'fact=', 'fact=0', 'fact=1&document=7', 'fact=1&fact=2', 'fact=1e0'])(
    'does not substitute a different fact for an unavailable or ambiguous link (%s)',
    async (query) => {
      const { calls } = fakeServer()
      openFacts('/patients/5/facts?' + query)
      expect(await screen.findByText('The linked fact is unavailable.')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Fact inspector' })).not.toBeInTheDocument()
      expect(calls.some(({ call }) => call.includes('/pages/'))).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Show all facts' }))
      expect(await screen.findByRole('region', { name: 'Extracted facts (5)' })).toBeInTheDocument()
      expect(inspector()).toBeInTheDocument()
    },
  )

  it('rejects malformed document links', async () => {
    fakeServer()
    openFacts('/patients/5/facts?document=bad')
    expect(await screen.findByText('No facts available for this document.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Fact inspector' })).not.toBeInTheDocument()
  })

  it('reopens a previously verified fact from the inspector', async () => {
    const { calls } = fakeServer()
    openFacts('/patients/5/facts?fact=1')
    const reopen = await screen.findByRole('button', { name: 'Reopen metformin 500 mg twice daily' })
    fireEvent.click(reopen)
    expect(await screen.findByRole('button', { name: 'Approve metformin 500 mg twice daily' })).toBeInTheDocument()
    expect(posts(calls)).toEqual([{ call: 'POST /api/facts/1/reopen', body: { note: null } }])
  })

  it('never substitutes another source for a linked document with no available facts', async () => {
    fakeServer()
    openFacts('/patients/5/facts?document=99')
    expect(await screen.findByText('No facts available for this document.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Fact inspector' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all documents' }))
    expect(inspector()).toBeInTheDocument()
  })

  it('opens a linked document and keeps the inspector synced across documents', async () => {
    fakeServer()
    openFacts('/patients/5/facts?document=7')
    const picker = await screen.findByLabelText('Document')
    expect(picker).toHaveValue('7')
    // The picker names the document, so the inspector gives the page alone.
    expect(inspector()).toHaveTextContent('Page 1')
    expect(inspector()).not.toHaveTextContent('labs_1020.pdf')
    fireEvent.change(picker, { target: { value: '' } })
    expect(await screen.findByRole('region', { name: 'Extracted facts (5)' })).toBeInTheDocument()
    await select('penicillin (rash)')
    expect(inspector()).toHaveTextContent('discharge_lakeview.pdf')
    expect(inspector()).not.toHaveTextContent('labs_1020.pdf')
    expect(within(inspector()).getByRole('group', { name: 'Review penicillin (rash)' })).toBeInTheDocument()
  })

  it('opens on the fact a link names, and marks a patient concern on it', async () => {
    fakeServer({ concerns: [{
      id: 1, fact_id: 1, document_id: 3, fact_name: 'metformin', document_filename: 'discharge_lakeview.pdf',
      doc_type: 'discharge_summary', message: 'I take <b>850</b> mg.', created_at: '2026-12-04T09:00:00Z',
      status: 'open', answer: null, answered_by_name: null, answered_at: null,
    }] })
    openFacts('/patients/5/facts?fact=1')

    const metformin = await cardFor('metformin 500 mg twice daily')
    expect(metformin).toHaveClass('is-selected')
    await waitFor(() => expect(metformin).toHaveTextContent('Patient concern'))
    expect(inspector()).toHaveTextContent('The patient wrote on 4 Dec 2026: “I take <b>850</b> mg.” Answer it on the Documents tab.')
    expect(inspector().querySelector('b')).toBeNull()
    expect(await cardFor('penicillin (rash)')).not.toHaveTextContent('Patient concern')
  })

  it('opens on the facts waiting for review, filters by status, and remembers the choice', async () => {
    window.sessionStorage.removeItem('careloop.factFilter')
    fakeServer()
    openFacts()

    const filters = await screen.findByRole('group', { name: 'Show facts' })
    expect(within(filters).getByRole('button', { name: 'Waiting for review (3)' })).toHaveAttribute('aria-pressed', 'true')
    expect(await cardFor('penicillin (rash)')).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'metformin 500 mg twice daily' })).not.toBeInTheDocument()
    expect(bar('chronic kidney disease, stage 2')).toHaveTextContent('Fact 1 of 3')

    fireEvent.click(within(filters).getByRole('button', { name: 'Verified (1)' }))
    expect(await cardFor('metformin 500 mg twice daily')).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'penicillin (rash)' })).not.toBeInTheDocument()
    expect(window.sessionStorage.getItem('careloop.factFilter')).toBe('verified')

    fireEvent.click(within(filters).getByRole('button', { name: 'All (4)' }))
    expect(await cardFor('penicillin (rash)')).toBeInTheDocument()
  })

  it('folds a kind’s group from its heading', async () => {
    fakeServer()
    openFacts()

    await cardFor('metformin 500 mg twice daily')
    const toggle = screen.getByRole('button', { name: /^Medications 2/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('article', { name: 'metformin 500 mg twice daily' })).not.toBeInTheDocument()
  })

  it("offers evidence search over this patient's documents, for nurses too", async () => {
    const { calls } = fakeServer({ role: 'nurse' })
    openFacts()

    await screen.findByRole('region', { name: 'Extracted facts (4)' })
    expect(screen.queryByRole('dialog', { name: 'Search documents' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    const panel = screen.getByRole('dialog', { name: 'Search documents' })
    expect(panel).toHaveTextContent(TEST_PATIENT.full_name)
    expect(panel).toHaveTextContent(TEST_PATIENT.mrn)
    expect(within(panel).getByRole('searchbox')).toHaveFocus()
    fireEvent.change(within(panel).getByRole('searchbox'), { target: { value: 'potassium' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(calls.map((c) => c.call)).toContain('POST /api/patients/5/search'))
  })

  it('closes evidence search with its button or Escape and puts focus back on the search button', async () => {
    fakeServer()
    openFacts()

    await screen.findByRole('region', { name: 'Extracted facts (4)' })
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    expect(screen.getByRole('button', { name: 'Search documents' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
    expect(screen.queryByRole('dialog', { name: 'Search documents' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search documents' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Search documents' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search documents' })).toHaveFocus())
  })

  it('keeps the toast with the server’s words when an undo is refused', async () => {
    const { state } = fakeServer()
    openFacts()

    const penicillin = await select('penicillin (rash)')
    fireEvent.click(within(bar('penicillin (rash)')).getByRole('button', { name: 'Reject penicillin (rash)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject fact' }))
    await waitFor(() => expect(penicillin).toHaveTextContent('Rejected'))
    state.refuse = Response.json({ detail: 'This fact is already waiting for review.' }, { status: 409 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo rejecting penicillin (rash)' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('This fact is already waiting for review.')
    expect(screen.getByRole('button', { name: 'Undo rejecting penicillin (rash)' })).toBeEnabled()
  })

  it('approves nothing when the confirmation is cancelled, and gives focus back to Approve', async () => {
    const { calls } = fakeServer()
    openFacts()

    const ckd = await select('chronic kidney disease, stage 2')
    fireEvent.click(within(bar('chronic kidney disease, stage 2')).getByRole('button', { name: 'Approve chronic kidney disease, stage 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('form', { name: /Confirm approving/ })).not.toBeInTheDocument()
    expect(calls.some((c) => c.call === 'POST /api/facts/4/approve')).toBe(false)
    expect(ckd).toHaveTextContent('Unverified')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Approve chronic kidney disease, stage 2' })).toHaveFocus())
  })

  it('keeps the confirmation open with the server’s words when it refuses', async () => {
    const { state } = fakeServer()
    openFacts()

    await select('chronic kidney disease, stage 2')
    fireEvent.click(screen.getByRole('button', { name: 'Approve chronic kidney disease, stage 2' }))
    state.refuse = Response.json({ detail: 'This fact is already approved.' }, { status: 409 })
    fireEvent.click(screen.getByRole('button', { name: 'Approve anyway' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('This fact is already approved.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve anyway' })).toHaveFocus())
  })

  it('decides by key while focus is in the list, and no key confirms an Unverified fact', async () => {
    const { calls } = fakeServer()
    openFacts()

    // The list opens on the Unverified diagnosis, the first row waiting.
    const ckd = await cardFor('chronic kidney disease, stage 2')
    expect(screen.getByRole('button', { name: 'Approve chronic kidney disease, stage 2' })).toHaveAttribute('aria-keyshortcuts', 'A')

    // A on an Unverified fact only opens its confirmation; A again, from the reasons, does nothing.
    fireEvent.keyDown(selectButton(ckd), { key: 'a' })
    const form = within(inspector()).getByRole('form', { name: 'Confirm approving chronic kidney disease, stage 2' })
    const reasons = within(form).getByText('This fact is Unverified.').closest('div')!
    await waitFor(() => expect(reasons).toHaveFocus())
    fireEvent.keyDown(reasons, { key: 'a' })
    fireEvent.keyDown(within(form).getByRole('button', { name: 'Approve anyway' }), { key: 'a' })
    expect(posts(calls)).toEqual([])

    // J and K move the selection down and up the rows as drawn, and focus with it.
    fireEvent.keyDown(selectButton(ckd), { key: 'j' })
    const penicillin = await cardFor('penicillin (rash)')
    expect(penicillin).toHaveClass('is-selected')
    await waitFor(() => expect(selectButton(penicillin)).toHaveFocus())
    fireEvent.keyDown(selectButton(penicillin), { key: 'j' })
    const metformin = await cardFor('metformin 500 mg twice daily')
    await waitFor(() => expect(selectButton(metformin)).toHaveFocus())
    fireEvent.keyDown(selectButton(metformin), { key: 'j' })
    const atorvastatin = await cardFor('atorvastatin 20 mg at night')
    await waitFor(() => expect(selectButton(atorvastatin)).toHaveFocus())
    fireEvent.keyDown(selectButton(atorvastatin), { key: 'k' })
    await waitFor(() => expect(selectButton(metformin)).toHaveFocus())

    // A approves a fact that passed its checks in one key.
    fireEvent.keyDown(selectButton(metformin), { key: 'j' })
    await waitFor(() => expect(selectButton(atorvastatin)).toHaveFocus())
    fireEvent.keyDown(selectButton(atorvastatin), { key: 'a' })
    await waitFor(() => expect(calls).toContainEqual({ call: 'POST /api/facts/3/approve', body: { note: null, acknowledge_unverified: false } }))

    // Nothing waits below it, so the review goes back to the first fact still waiting;
    // R opens its reject form, whose note takes the keys as text.
    await waitFor(() => expect(selectButton(ckd)).toHaveFocus())
    fireEvent.keyDown(selectButton(ckd), { key: 'r' })
    const note = within(inspector()).getByLabelText('Note')
    fireEvent.keyDown(note, { key: 'a' })
    expect(posts(calls)).toHaveLength(1)
  })

  it('ignores the keys outside the list and the bar, and when they are turned off', async () => {
    const { calls } = fakeServer()
    openFacts()

    const penicillin = await select('penicillin (rash)')
    fireEvent.keyDown(document.body, { key: 'a' })
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    const field = screen.getByRole('searchbox')
    for (const key of ['a', 'c', 'r', 'j', 'k']) fireEvent.keyDown(field, { key })
    expect(field).toHaveFocus()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(bar('penicillin (rash)')).toBeVisible()
    expect(posts(calls)).toEqual([])

    const toggle = screen.getByRole('button', { name: 'Keyboard shortcuts' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Next fact')).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use keyboard shortcuts' }))

    expect(screen.getByRole('button', { name: 'Approve penicillin (rash)' })).not.toHaveAttribute('aria-keyshortcuts')
    fireEvent.keyDown(selectButton(penicillin), { key: 'a' })
    expect(posts(calls)).toEqual([])
    expect(window.localStorage.getItem('careloop.reviewShortcuts')).toBe('off')
  })

  it('corrects a fact with the whole set of values and a note, keeping the AI’s reading in view', async () => {
    const { calls } = fakeServer()
    openFacts()

    await select('atorvastatin 20 mg at night')
    fireEvent.click(within(bar('atorvastatin 20 mg at night')).getByRole('button', { name: 'Correct atorvastatin 20 mg at night' }))
    const form = within(inspector()).getByRole('form', { name: 'Correct atorvastatin 20 mg at night' })
    expect(within(form).getByLabelText(/Name/)).toHaveFocus()
    fireEvent.change(within(form).getByLabelText('Dose'), { target: { value: '40' } })
    fireEvent.change(within(form).getByLabelText('Note'), { target: { value: ' confirmed 40 mg with patient ' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save correction' }))

    const corrected = await cardFor('atorvastatin 40 mg at night')
    expect(corrected).toHaveTextContent('Corrected by P. Nair')
    // The review moved on; the corrected fact shows what it replaced once opened again.
    fireEvent.click(selectButton(corrected))
    expect(inspector()).toHaveTextContent('The AI read: atorvastatin 20 mg at night')
    // The AI's value is struck through, so it reads as replaced.
    expect(within(inspector()).getByText('atorvastatin 20 mg at night').tagName).toBe('S')
    expect(inspector()).toHaveTextContent('Note: “confirmed 40 mg with patient”')
    expect(calls).toContainEqual({
      call: 'POST /api/facts/3/correct',
      body: {
        values: { ...NONE, kind: 'medication', name: 'atorvastatin', dose: 40, dose_unit_text: 'mg', frequency: 'at night' },
        note: 'confirmed 40 mg with patient',
      },
    })
    // A corrected fact can go back to the AI's values, or be corrected again.
    expect(screen.getByRole('button', { name: 'Use AI values for atorvastatin 40 mg at night' })).toHaveTextContent('Use AI values')
  })

  it('keeps the correction form open with the server’s words when it refuses', async () => {
    const { state } = fakeServer()
    openFacts()

    await select('penicillin (rash)')
    fireEvent.click(screen.getByRole('button', { name: 'Correct penicillin (rash)' }))
    state.refuse = Response.json({ detail: 'These are already the values in use.' }, { status: 422 })
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('These are already the values in use.')
    expect(screen.getByRole('form', { name: 'Correct penicillin (rash)' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save correction' })).toHaveFocus())
  })

  it('keeps a fact waiting, with the server’s words, when an approval is refused', async () => {
    const { state } = fakeServer()
    openFacts()

    const card = await select('penicillin (rash)')
    state.refuse = Response.json({ detail: 'Your access to this patient was removed.' }, { status: 404 })
    fireEvent.click(screen.getByRole('button', { name: 'Approve penicillin (rash)' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Your access to this patient was removed.')
    expect(card).not.toHaveTextContent('Approved')
    expect(screen.getByRole('button', { name: 'Approve penicillin (rash)' })).toBeEnabled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve penicillin (rash)' })).toHaveFocus())
  })

  it('corrects the name, whether a medication is taken now, and its date', async () => {
    const { calls } = fakeServer()
    openFacts()

    await select('atorvastatin 20 mg at night')
    fireEvent.click(screen.getByRole('button', { name: 'Correct atorvastatin 20 mg at night' }))
    const form = within(inspector()).getByRole('form', { name: 'Correct atorvastatin 20 mg at night' })
    fireEvent.change(within(form).getByLabelText(/Name/), { target: { value: ' atorvastatin calcium ' } })
    fireEvent.change(within(form).getByLabelText('Taking it now?'), { target: { value: 'false' } })
    fireEvent.change(within(form).getByLabelText('Date'), { target: { value: '2026-10-01' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save correction' }))

    expect(await cardFor('atorvastatin calcium 20 mg at night (stopped)')).toHaveTextContent('Corrected')
    expect(calls).toContainEqual({
      call: 'POST /api/facts/3/correct',
      body: {
        values: {
          ...NONE, kind: 'medication', name: 'atorvastatin calcium', dose: 20, dose_unit_text: 'mg',
          frequency: 'at night', active: false, fact_date: '2026-10-01',
        },
        note: null,
      },
    })
  })

  it('closes the correction and reject forms on Cancel, deciding nothing', async () => {
    const { calls } = fakeServer()
    openFacts()

    const card = await select('penicillin (rash)')
    fireEvent.click(screen.getByRole('button', { name: 'Correct penicillin (rash)' }))
    fireEvent.click(within(screen.getByRole('form', { name: 'Correct penicillin (rash)' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Correct penicillin (rash)' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Correct penicillin (rash)' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Reject penicillin (rash)' }))
    fireEvent.click(within(screen.getByRole('form', { name: 'Reject penicillin (rash)' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Reject penicillin (rash)' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reject penicillin (rash)' })).toHaveFocus())

    expect(posts(calls)).toEqual([])
    expect(card).not.toHaveTextContent('Rejected')
  })

  it('keeps the reject form open with the server’s words when it refuses', async () => {
    const { state } = fakeServer()
    openFacts()

    await select('penicillin (rash)')
    fireEvent.click(screen.getByRole('button', { name: 'Reject penicillin (rash)' }))
    state.refuse = Response.json({ detail: 'This fact is already rejected.' }, { status: 409 })
    fireEvent.click(screen.getByRole('button', { name: 'Reject fact' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('This fact is already rejected.')
    expect(screen.getByRole('form', { name: 'Reject penicillin (rash)' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reject fact' })).toHaveFocus())
  })

  it("shows each fact's history from the patient's audit log, loaded once", async () => {
    const event = (id: number, action: string, target: number, note: string | null): AuditEvent => ({
      id, created_at: '2026-11-28T16:02:00Z', actor_id: 2, actor_name: 'Priya Nair', action,
      target_type: action.split('.')[0], target_id: target, details: note ? { note } : null,
    })
    const { calls } = fakeServer({
      audit: [
        event(3, 'fact.approved', 1, 'matches the <b>letter</b>'),
        event(2, 'fact.reopened', 1, null),
        event(1, 'conflict.resolved', 2, 'not this fact'),
      ],
    })
    openFacts()

    await select('metformin 500 mg twice daily')
    const history = await within(inspector()).findByRole('list', { name: 'History' })
    expect(history).toHaveTextContent(/Approved by P\. Nair, 28 Nov 2026/)
    expect(history).toHaveTextContent('With note: matches the <b>letter</b>')
    expect(history.querySelector('b')).toBeNull()
    fireEvent.click(within(inspector()).getByRole('button', { name: /Show history/ }))
    expect(history).toHaveTextContent('Reopened by P. Nair')
    // A conflict's entry with the same id is not this fact's.
    await select('penicillin (rash)')
    expect(within(inspector()).queryByRole('list', { name: 'History' })).not.toBeInTheDocument()
    expect(calls.filter((c) => c.call.startsWith('GET /api/patients/5/audit'))).toHaveLength(1)
  })

  it('says why when the source page cannot be shown', async () => {
    const onPage3 = fact(3, { kind: 'medication', name: 'atorvastatin', dose: 20, dose_unit_text: 'mg' },
      'Atorvastatin 20 mg', {})
    onPage3.extracted.page = 3
    fakeServer({ facts: [onPage3] })
    openFacts()

    const source = await screen.findByRole('region', { name: 'discharge_lakeview.pdf · page 3' })
    expect(await within(source).findByText('This page has no text to show.')).toBeInTheDocument()
    // The original is still one click away.
    expect(within(source).getByRole('link', { name: 'Open the original, page 3' })).toBeInTheDocument()
  })

  it('switches documents, and shows a transcribed page as plain text', async () => {
    fakeServer()
    openFacts()

    fireEvent.change(await screen.findByLabelText('Document'), { target: { value: '7' } })

    expect(await screen.findByRole('region', { name: 'Extracted facts (1)' })).toBeInTheDocument()
    const source = screen.getByRole('region', { name: 'labs_1020.pdf · page 1' })
    expect(await within(source).findByText(/The AI transcribed this text from an image/)).toBeInTheDocument()
    // The page's markup is shown as text, never run as HTML.
    expect(source.querySelector('b')).toBeNull()
    expect(source).toHaveTextContent('<b>Potassium</b> 4.3 mmol/L')
  })

  it('explains an empty list with the next step, and still offers the search', async () => {
    fakeServer({ facts: [] })
    openFacts()
    expect(await screen.findByText('No facts yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Documents' })).toHaveAttribute('href', '/patients/5/documents')
    // A read document can have passages to find even when no fact came out of it.
    fireEvent.click(screen.getByRole('button', { name: 'Search documents' }))
    const dialog = screen.getByRole('dialog', { name: 'Search documents' })
    expect(dialog).toHaveTextContent(TEST_PATIENT.mrn)
    expect(within(dialog).getByRole('searchbox')).toHaveFocus()
  })

  it('shows the server’s message when the facts cannot load, and tries again', async () => {
    const { state, stored } = fakeServer({ facts: Response.json({ detail: 'Patient not found.' }, { status: 404 }) })
    openFacts()
    expect(await screen.findByRole('alert')).toHaveTextContent('Patient not found.')

    state.factsFail = null
    stored.push(...facts())
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('region', { name: 'Extracted facts (4)' })).toBeInTheDocument()
  })
})
