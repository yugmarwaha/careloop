// For the portal's tests: a patient's record and a fake backend that answers the
// portal's calls. Every request is recorded, so a test can check what was sent.
import { vi } from 'vitest'
import type {
  Concern,
  HistoryEntry,
  PortalDocument,
  PortalItem,
  PortalOverview,
  PortalProfile,
  PortalRecord,
} from '../../api/client'

export const PATIENT_USER = {
  id: 6, email: 'syn-00412@patient.example', full_name: 'Daniel Reyes', role: 'patient',
}

/** A verified medicine; pass what differs. */
export function portalItem(overrides: Partial<PortalItem> = {}): PortalItem {
  return {
    fact_id: 1, kind: 'medication', name: 'metformin',
    verification: 'verified', verified_by_name: 'Dr. Priya Nair',
    verified_at: '2026-12-03T15:00:00Z', corrected: false, amount_hidden: false,
    dose: 500, dose_unit_text: 'mg', how_often: '2 times a day', how_taken: 'by mouth',
    active: true, reaction: null, value: null, value_text: null, value_unit_text: null,
    date: null, quote: 'Metformin 500 mg twice daily', document_id: 1,
    doc_type: 'discharge_summary', document_date: '2026-06-03', page: 2,
    in_open_conflict: false, open_concern: false,
    ...overrides,
  }
}

export const PROFILE: PortalProfile = {
  full_name: 'Daniel Reyes', date_of_birth: '1961-03-02', age: 65, sex: 'male',
  mrn: 'SYN-00412',
  care_team: [{ name: 'Nkem Okafor', role: 'nurse' }, { name: 'Priya Nair', role: 'clinician' }],
  counts: { verified: 12, not_yet_verified: 3 },
  open_concern_count: 0, answered_concern_count: 0,
}

export const RECORD: PortalRecord = {
  medicines: [
    portalItem(),
    portalItem({
      fact_id: 3, name: 'lisinopril', verification: 'not_yet_verified', verified_by_name: null,
      verified_at: null, dose: 10, how_often: '1 time a day', how_taken: null,
      quote: 'Lisinopril 10 mg daily', in_open_conflict: true,
    }),
  ],
  stopped_medicines: [portalItem({ fact_id: 4, name: 'aspirin', active: false, dose: 81 })],
  allergies: [
    portalItem({
      fact_id: 5, kind: 'allergy', name: 'penicillin', reaction: 'rash', dose: null,
      dose_unit_text: null, how_often: null, how_taken: null, active: null,
      quote: 'Penicillin (rash)',
    }),
  ],
  conditions: [],
  test_results: [
    {
      name: 'HbA1c',
      results: [
        portalItem({
          fact_id: 7, kind: 'lab_result', name: 'hba1c', verification: 'not_yet_verified',
          verified_by_name: null, verified_at: null, dose: null, dose_unit_text: null,
          how_often: null, how_taken: null, active: null, value: 7.2, value_unit_text: '%',
          quote: 'HbA1c 7.2 %', document_id: 2, doc_type: 'lab_report',
          document_date: '2026-10-02',
        }),
        portalItem({
          fact_id: 6, kind: 'lab_result', name: 'HbA1c', dose: null, dose_unit_text: null,
          how_often: null, how_taken: null, active: null, value: 7.9, value_unit_text: '%',
          date: '2026-06-03', quote: 'HbA1c 7.9 %',
        }),
      ],
    },
  ],
}

export const OVERVIEW: PortalOverview = {
  sentences: ['Your records list metformin 500 mg.', 'Your records list a penicillin allergy.'],
  approved_by_name: 'Dr. Priya Nair',
  approved_at: '2026-12-04T10:00:00Z',
}

/** A document added `daysAgo` days before now. */
export function portalDocument(id: number, daysAgo: number, overrides: Partial<PortalDocument> = {}): PortalDocument {
  return {
    id, filename: `doc${id}.pdf`, doc_type: 'lab_report', document_date: '2026-10-02',
    dated_by: 'document', added_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    added_by_name: 'Nkem Okafor', added_by_role: 'nurse', state: 'ready', item_count: 3,
    verified_count: 1, open_concern: false,
    ...overrides,
  }
}

export interface PortalAnswers {
  me?: PortalProfile
  record?: PortalRecord
  overview?: PortalOverview | null
  documents?: PortalDocument[]
  history?: HistoryEntry[]
  concerns?: Concern[]
  /** The answer to `POST /portal/concerns`: a concern, or a refusal. */
  raise?: (body: Record<string, unknown>) => Response
}

export interface Sent {
  url: string
  method: string
  body: Record<string, unknown> | null
}

/** Stubs `fetch` for a signed-in patient. Returns the requests sent. */
export function fakePortal(answers: PortalAnswers = {}): Sent[] {
  const sent: Sent[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    sent.push({ url, method, body })
    if (url === '/api/auth/me') return Response.json(PATIENT_USER)
    if (url === '/api/portal/me') return Response.json(answers.me ?? PROFILE)
    if (url === '/api/portal/record') return Response.json(answers.record ?? RECORD)
    if (url === '/api/portal/overview') return Response.json(answers.overview === undefined ? OVERVIEW : answers.overview)
    if (url === '/api/portal/documents') return Response.json(answers.documents ?? [])
    if (url === '/api/portal/history') return Response.json(answers.history ?? [])
    if (url === '/api/portal/concerns' && method === 'GET') return Response.json(answers.concerns ?? [])
    if (url === '/api/portal/concerns' && method === 'POST' && body) {
      return answers.raise ? answers.raise(body) : Response.json(concern(body), { status: 201 })
    }
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  return sent
}

/** The concern the backend saves for `body`. */
export function concern(body: Record<string, unknown>, overrides: Partial<Concern> = {}): Concern {
  return {
    id: 1, fact_id: (body.fact_id as number | undefined) ?? null,
    document_id: (body.document_id as number | undefined) ?? 1, fact_name: 'metformin',
    document_filename: 'discharge.pdf', doc_type: 'discharge_summary',
    message: String(body.message), created_at: '2026-12-05T09:00:00Z', status: 'open',
    answer: null, answered_by_name: null, answered_at: null,
    ...overrides,
  }
}
