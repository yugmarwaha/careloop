import type { AuditEvent as PatientAuditEvent } from '../components/AuditTrailStrip'
// The one way the frontend calls the backend. Each endpoint gets a typed function
// here, so the URL, the JSON parsing and the error shape live in one place.

const BASE = '/api'

/** A failed call. `message` is safe to show the user; `status` is 0 when the
 * server could not be reached. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

let onUnauthorized: (() => void) | null = null

/** Calls `handler` whenever the backend answers 401: the session ended, expired, or
 * its user was deactivated. The auth context uses it to return to sign-in, so no
 * screen handles a lost session itself. Returns a function that removes it. */
export function setUnauthorizedHandler(handler: () => void): () => void {
  onUnauthorized = handler
  return () => {
    if (onUnauthorized === handler) onUnauthorized = null
  }
}

/** The message for an error answer that carries no sentence of its own. FastAPI puts
 * its sentence in `detail`, which always wins. Without one, a 5xx is nginx's own page
 * while the API is down or restarting (or an unhandled crash), so the user is told to
 * wait rather than shown "Bad Gateway"; a 422 is FastAPI's list of field problems. */
function fallbackMessage(response: Response): string {
  if (response.status >= 500) return 'The CareLoop server is not answering. Try again in a minute.'
  if (response.status === 422) return 'CareLoop could not use what was sent. Check the details and try again.'
  return response.statusText || `Request failed (${response.status}).`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, init)
  } catch {
    throw new ApiError(0, 'CareLoop cannot reach the server. Check your connection.')
  }
  if (response.status === 401) onUnauthorized?.()
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null
    const detail = typeof body?.detail === 'string' ? body.detail : null
    throw new ApiError(response.status, detail ?? fallbackMessage(response))
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/** The message to show for anything a call threw: the backend's own words for an
 * `ApiError`, a generic sentence for anything else. */
export function errorMessage(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : 'Something went wrong.'
}

function post<T>(path: string, body?: unknown): Promise<T> {
  if (body === undefined) return request<T>(path, { method: 'POST' })
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export interface Health {
  status: 'ok'
}

/** `patient` is a portal account: it reads its own record through `/portal` only. */
export type Role = 'nurse' | 'clinician' | 'admin' | 'patient'

/** The signed-in user, as `/auth/login` and `/auth/me` return them. */
export interface User {
  id: number
  email: string
  full_name: string
  role: Role
}

/** A user as the admin screen sees them (`/admin/users`). */
export interface AdminUser extends User {
  is_active: boolean
  created_at: string
  /** A portal account's patient; null for staff and admins. */
  patient_id: number | null
  patient_name: string | null
}

export interface NewUser {
  email: string
  full_name: string
  role: Role
  /** The initial password, 12 to 1,024 characters; only its hash is stored. */
  password: string
  /** Required for role `patient`, refused for the others. A patient with an account
   * already gets 409. */
  patient_id?: number | null
}

/** A patient as the admin sees them: enough to pick one, no clinical content. The birth
 * date tells two patients of the same name apart. */
export interface AdminPatient {
  id: number
  mrn: string
  full_name: string
  date_of_birth: string | null
}

/** One staff member's access to a patient. `since` is when it was given. */
export interface StaffAccess {
  user_id: number
  full_name: string
  role: Role
  is_active: boolean
  since: string
}

/** One audit entry for the admin: who, which action, which patient, and when. */
export interface AuditEvent {
  id: number
  created_at: string
  actor_name: string
  action: string
  patient_id: number | null
  patient_name: string | null
  patient_mrn: string | null
  /** The user an admin's `user.*` action changed; null for every other action. */
  user_name: string | null
}

// --- patients (backend/app/patients.py) -----------------------------------------------

export type Sex = 'female' | 'male' | 'other'

/** A patient's summary in one word (`summary_status` in backend/app/summary.py):
 * `generating` while one is written; otherwise the newest Ready summary's `ready` or
 * `out_of_date`, even after a newer attempt failed; `failed` when none was ever Ready;
 * `none` before the first. Not `SummaryAttempt['status']`, which is one attempt's. */
export type SummaryState = 'none' | 'generating' | 'ready' | 'out_of_date' | 'failed'

/** A patient as their nurses and clinicians see them, in the list and the workspace
 * heading. */
export interface Patient {
  id: number
  mrn: string
  full_name: string
  /** `YYYY-MM-DD`, or null when not known. */
  date_of_birth: string | null
  /** Whole years today, worked out by the backend; null without a date of birth. */
  age: number | null
  sex: Sex | null
  /** Facts still Pending or Unverified. */
  waiting_count: number
  /** Conflicts no clinician has resolved or dismissed. */
  open_conflict_count: number
  /** Documents whose reading failed, waiting for **Retry** on the Documents tab. */
  failed_document_count: number
  /** Documents still Queued or Reading, so their status can still change. */
  reading_document_count: number
  /** The patient's portal concerns no one has answered yet. */
  open_concern_count: number
  latest_document_at?: string | null
  work_previews?: Partial<Record<'conflicts' | 'facts' | 'concerns' | 'failed' | 'reading', {
    issue: string | null
    source: string
  }>>
  summary_status: SummaryState
}

/** What **Create patient** sends. The backend trims the values, upper-cases the MRN,
 * and answers 409 when the MRN is taken. */
export interface NewPatient {
  mrn: string
  full_name: string
  /** `YYYY-MM-DD`, or null when not known. Never in the future. */
  date_of_birth: string | null
  sex: Sex | null
}

// --- documents (backend/app/documents.py) --------------------------------------------

export type DocumentStatus = 'queued' | 'reading' | 'done' | 'failed'
export type DocumentType = 'prescription' | 'lab_report' | 'discharge_summary' | 'unknown'

/** The largest file the backend accepts. The screen checks it before sending, because a
 * body over nginx's 11 MB cap gets nginx's own page instead of the backend's message. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

/** One uploaded document, as the patient's list and `GET /documents/{id}` return it.
 * Named `PatientDocument` because `Document` is the browser's own page object. */
export interface PatientDocument {
  id: number
  patient_id: number
  filename: string
  mime_type: string
  doc_type: DocumentType
  /** `YYYY-MM-DD`, or null when nobody gave one. */
  document_date: string | null
  status: DocumentStatus
  /** Plain words for the user; set only when `status` is `failed`. */
  failure_reason: string | null
  uploaded_by: number
  uploaded_by_name: string
  fact_count: number
  created_at: string
  updated_at: string
  /** Set while the document is hidden from the patient's portal: when, who and why. */
  portal_hidden_at: string | null
  portal_hidden_by_name: string | null
  portal_hidden_reason: string | null
}

export interface NewDocument {
  file: File
  docType: DocumentType
  /** `YYYY-MM-DD`, or null to leave it unknown. */
  documentDate: string | null
}

/** Where the browser opens a document's original file. A plain URL, not a fetch, so the
 * browser's own viewer shows it and the session cookie goes with it. */
export function documentFileUrl(documentId: number): string {
  return `${BASE}/documents/${documentId}/file`
}

// --- facts and the timeline (backend/app/facts.py, backend/app/timeline.py) ------------

export type FactKind = 'medication' | 'allergy' | 'diagnosis' | 'lab_result'

/** What a fact says: the model's values, or a clinician's correction. Fields that do not
 * apply to the kind are null. Units and frequencies are as the document wrote them. */
export interface FactValues {
  kind: FactKind
  name: string
  dose: number | null
  dose_unit_text: string | null
  frequency: string | null
  route: string | null
  /** False when the document says the medication was stopped. */
  active: boolean | null
  reaction: string | null
  value: number | null
  value_text: string | null
  value_unit_text: string | null
  fact_date: string | null
}

export interface TimelineFact {
  id: number
  kind: FactKind
  /** The values are a clinician's correction, not the model's. */
  corrected: boolean
  values: FactValues
}

/** One document on the patient's timeline, with the facts a clinician accepted. */
export interface TimelineEntry {
  document_id: number
  filename: string
  doc_type: DocumentType
  /** `YYYY-MM-DD`: the document's own date, or its upload day when it has none. */
  date: string
  dated_by: 'document' | 'upload'
  /** Facts on this document still waiting for review; they are not in `facts`. */
  waiting_count: number
  facts: TimelineFact[]
}

// --- fact review (backend/app/fact_review.py) ----------------------------------------

/** `unverified`: a check failed, such as the quote not being on its page; `problems`
 * says why. Only `approved` and `corrected` facts reach the summary and the timeline. */
export type FactStatus = 'pending' | 'unverified' | 'approved' | 'corrected' | 'rejected'

/** The model's values with where it found them. Never edited: a correction sits beside it. */
export interface ExtractedFact extends FactValues {
  quote: string
  page: number
  /** The model's own guess, not a measured probability: shown, never used to decide. */
  confidence: number
}

/** One passage an evidence search found (`POST /patients/{id}/search`): a chunk of at
 * most 250 words from one page. The text came from an uploaded file: show it as text. */
export interface SearchResult {
  document_id: number
  filename: string
  page: number
  text: string
}

/** The longest note a fact or conflict decision keeps (`NOTE_MAX` in
 * backend/app/fact_review.py, which conflict review shares). */
export const NOTE_MAX = 1000

export interface FactReview {
  reviewed_by: number
  reviewer_name: string
  reviewed_at: string
  /** The clinician's own words. Shown as plain text, never as HTML. */
  note: string | null
}

/** One fact as the review screen sees it (`GET /patients/{id}/facts`). */
export interface ReviewFact {
  id: number
  patient_id: number
  document_id: number
  document_filename: string
  status: FactStatus
  /** Why the fact is Unverified, in plain words; empty when every check passed. */
  problems: string[]
  /** Approving it accepts values that failed a check, so the clinician must confirm
   * they checked the original: `approveFact(id, note, true)`, or the backend says 422. */
  needs_acknowledgement: boolean
  extracted: ExtractedFact
  correction: { values: FactValues; note: string | null } | null
  /** The values in use: the correction if there is one, else the model's. */
  current: FactValues
  /** A medication's or allergy's generic name and drug class, once normalization has
   * found them; null for other kinds and before then. */
  normalized_name: string | null
  drug_class: string | null
  /** Null while the fact waits for a clinician. */
  review: FactReview | null
}

/** One page's text as the evidence check read it. `transcription` means the model wrote
 * it from an image, so it is weaker evidence than a PDF's own text. */
export interface PageText {
  page: number
  text: string
  source: 'pdf_text' | 'transcription'
}

// --- conflicts (backend/app/conflicts.py, backend/app/conflict_review.py) -------------

/** C1 dose, frequency or route; C2 allergy and medication; C3 stopped drug listed as
 * active; C4 required information missing; C5 a contradiction the model found. */
export type ConflictRule = 'C1' | 'C2' | 'C3' | 'C4' | 'C5'
export type ConflictStatus = 'open' | 'resolved' | 'dismissed'

export interface ConflictDecision {
  decided_by: number
  decider_name: string
  decided_at: string
  /** The clinician's own words. Shown as plain text, never as HTML. */
  note: string | null
}

/** One action on a conflict, from the audit log: a decision or a reopening. */
export interface ConflictEvent {
  action: 'conflict.resolved' | 'conflict.dismissed' | 'conflict.reopened'
  actor_name: string
  at: string
  /** The clinician's own words. Shown as plain text, never as HTML. */
  note: string | null
}

/** One possible conflict: where two of the patient's facts disagree, or one fact lacks
 * what it needs. CareLoop never says which source is right; a clinician decides. */
export interface Conflict {
  id: number
  patient_id: number
  rule: ConflictRule
  status: ConflictStatus
  /** Each difference in plain words. */
  reasons: string[]
  /** The two facts side by side, or the one fact of a C4. */
  facts: ReviewFact[]
  /** Null while the conflict is open. */
  decision: ConflictDecision | null
  /** Every decision and reopening, oldest first; the last is `decision` when decided. */
  history: ConflictEvent[]
  created_at: string
}

export interface ConflictsView {
  /** Open ones first, then newest first. */
  conflicts: Conflict[]
  /** Medication and allergy facts still without a generic name: the rules compare them
   * by the name as written, so a conflict between two spellings may be missing. */
  unnormalized_count: number
}

// --- the summary (backend/app/summary.py) ----------------------------------------------

/** Where one sentence's fact comes from, so the screen can open the source page. */
export interface Citation {
  fact_id: number
  document_id: number
  document_filename: string
  page: number
}

/** A Ready summary: only the sentences that passed the citation check. */
export interface Summary {
  id: number
  requested_by_name: string
  created_at: string
  finished_at: string | null
  out_of_date: boolean
  /** Plain words, such as "a new document was added on 20 Oct 2026". */
  out_of_date_reasons: string[]
  sentences: { text: string; citations: Citation[] }[]
  /** Sentences the citation check removed. */
  dropped_count: number
}

/** A newer attempt than the Ready summary: still being written, or failed and why. */
export interface SummaryAttempt {
  id: number
  status: 'generating' | 'ready' | 'failed'
  failure_reason: string | null
  requested_by_name: string
  created_at: string
}

export interface SummaryView {
  /** Null until a summary has been Ready once. */
  current: Summary | null
  /** Null when the latest attempt is `current`. A failure never hides `current`. */
  attempt: SummaryAttempt | null
}

// --- the patient overview (backend/app/patient_overview.py) ----------------------------

/** A Ready patient overview as staff see it: the sentences the patient would read, with
 * their citations, and where its approval stands. */
export interface PatientOverview extends Summary {
  approved_by_name: string | null
  approved_at: string | null
  /** Approved and nothing blocks it now: the patient sees it in their portal. */
  approved: boolean
  /** Why it cannot be approved, or shown, now, in plain words; empty when nothing does. */
  approval_blockers: string[]
}

export interface PatientOverviewView {
  current: PatientOverview | null
  attempt: SummaryAttempt | null
}

// --- the patient portal (backend/app/portal.py, decision raggarwal24/015) ---------------
// Every call takes the patient from the session: no portal URL holds a patient id.

/** Verified: a clinician approved or corrected it. Not yet verified: Pending or Unverified. */
export type Verification = 'verified' | 'not_yet_verified'

/** One fact as the patient sees it, with its current values only. */
export interface PortalItem {
  fact_id: number
  kind: FactKind
  name: string
  verification: Verification
  verified_by_name: string | null
  verified_at: string | null
  /** The clinician changed what the computer read. */
  corrected: boolean
  /** An Unverified fact: its dose, value, units and quote are left out, since the number
   * may be the mistake. The page sends the patient to the original document instead. */
  amount_hidden: boolean
  dose: number | null
  dose_unit_text: string | null
  /** "2 times a day", or as the document wrote it. */
  how_often: string | null
  /** "by mouth", or as the document wrote it. */
  how_taken: string | null
  /** False: the document says it was stopped. */
  active: boolean | null
  reaction: string | null
  value: number | null
  value_text: string | null
  value_unit_text: string | null
  /** When it happened, if the document says. */
  date: string | null
  /** The document's own words; null when `amount_hidden`. */
  quote: string | null
  document_id: number
  doc_type: DocumentType
  /** The document's date, or its upload day when it has none. */
  document_date: string
  page: number
  in_open_conflict: boolean
  /** The patient told the clinic about it and has no answer yet. */
  open_concern: boolean
}

/** One test's results, newest first. */
export interface TestResults {
  name: string
  results: PortalItem[]
}

/** The My health page's five sections, verified items first in each list. */
export interface PortalRecord {
  medicines: PortalItem[]
  stopped_medicines: PortalItem[]
  allergies: PortalItem[]
  conditions: PortalItem[]
  test_results: TestResults[]
}

export type PortalDocumentState = 'being_read' | 'ready' | 'checking'

export interface PortalDocument {
  id: number
  filename: string
  doc_type: DocumentType
  document_date: string
  /** `upload` when the document has no date and `document_date` is its upload day. */
  dated_by: 'document' | 'upload'
  added_at: string
  added_by_name: string
  added_by_role: Role
  state: PortalDocumentState
  item_count: number
  verified_count: number
  open_concern: boolean
}

export interface HistoryEntry {
  document: PortalDocument
  items: PortalItem[]
}

export interface PortalProfile {
  full_name: string
  date_of_birth: string | null
  age: number | null
  sex: Sex | null
  mrn: string
  /** Active assigned nurses and clinicians, by name; never an email. */
  care_team: { name: string; role: Role }[]
  counts: { verified: number; not_yet_verified: number }
  open_concern_count: number
  answered_concern_count: number
}

export type ConcernStatus = 'open' | 'answered'

/** "Something looks wrong": the patient's message about one fact or one document. */
export interface Concern {
  id: number
  /** Null for a concern about the whole document. */
  fact_id: number | null
  document_id: number
  fact_name: string | null
  document_filename: string
  doc_type: DocumentType
  message: string
  created_at: string
  status: ConcernStatus
  answer: string | null
  answered_by_name: string | null
  answered_at: string | null
}

/** Exactly one of `fact_id` and `document_id`. */
export type NewConcern = ({ fact_id: number } | { document_id: number }) & { message: string }

/** The longest message a concern keeps; the backend refuses a longer one. */
export const CONCERN_MAX = 1000

/** The overview a clinician approved and that is still current: its kept sentences only. */
export interface PortalOverview {
  sentences: string[]
  approved_by_name: string
  approved_at: string
}

/** The patient's own calls. A document of another patient, or one staff hid, answers 404. */
export const portalApi = {
  me: () => request<PortalProfile>('/portal/me'),
  record: () => request<PortalRecord>('/portal/record'),
  documents: () => request<PortalDocument[]>('/portal/documents'),
  history: () => request<HistoryEntry[]>('/portal/history'),
  concerns: () => request<Concern[]>('/portal/concerns'),
  /** 409 when one is already open on the item, 429 past 20 in a day, each with a sentence. */
  raiseConcern: (concern: NewConcern) => post<Concern>('/portal/concerns', concern),
  /** Null until a clinician approves one, and while the approved one is out of date. */
  overview: () => request<PortalOverview | null>('/portal/overview'),
}

/** Where the browser opens one of the patient's own documents, at a page when given. */
export function portalFileUrl(documentId: number, page?: number): string {
  const url = `${BASE}/portal/documents/${documentId}/file`
  return page === undefined ? url : `${url}#page=${page}`
}

export const api = {
  health: () => request<Health>('/health'),
  /** Starts a session; the backend sets its HttpOnly cookie, which scripts never see. */
  logIn: (email: string, password: string) => post<User>('/auth/login', { email, password }),
  logOut: () => post<void>('/auth/logout'),
  /** Who is signed in. Throws `ApiError` with status 401 when nobody is. */
  me: () => request<User>('/auth/me'),
  /** Any signed-in user's own password. 204, and the user's other sessions end; a wrong
   * current password, or a new one under 12 characters or the same, gets 422 with a
   * sentence. */
  changePassword: (current: string, next: string) =>
    post<void>('/auth/password', { current_password: current, new_password: next }),

  // Admin only (`/admin`). The backend refuses every other role with 403.
  users: () => request<AdminUser[]>('/admin/users'),
  addUser: (user: NewUser) => post<AdminUser>('/admin/users', user),
  deactivateUser: (userId: number) => post<AdminUser>(`/admin/users/${userId}/deactivate`),
  patients: () => request<AdminPatient[]>('/admin/patients'),
  staffWithAccess: (patientId: number) =>
    request<StaffAccess[]>(`/admin/patients/${patientId}/assignments`),
  grantAccess: (patientId: number, userId: number) =>
    post<StaffAccess>(`/admin/patients/${patientId}/assignments`, { user_id: userId }),
  removeAccess: (patientId: number, userId: number) =>
    request<void>(`/admin/patients/${patientId}/assignments/${userId}`, { method: 'DELETE' }),
  recentAudit: (limit = 10) => request<AuditEvent[]>(`/audit?limit=${limit}`),
  /** The whole patient's audit log, newest first. Callers filter by `target_type` and
   * `target_id` for the fact or conflict they show (AuditTrailStrip). */
  patientAudit: (patientId: number, limit = 200) =>
    request<PatientAuditEvent[]>(`/patients/${patientId}/audit?limit=${limit}`),

  // Patients: nurses and clinicians. A patient they are not assigned to answers 404.
  /** The signed-in user's assigned patients, by name. Not `patients`, the admin's. */
  assignedPatients: () => request<Patient[]>('/patients'),
  /** Creates the patient and assigns the user to it, in one step. */
  createPatient: (patient: NewPatient) => post<Patient>('/patients', patient),
  patient: (patientId: number) => request<Patient>(`/patients/${patientId}`),

  // Documents: nurses and clinicians assigned to the patient.
  documents: (patientId: number) =>
    request<PatientDocument[]>(`/patients/${patientId}/documents`),
  /** Sent as multipart form data; the browser sets its Content-Type with the boundary. */
  uploadDocument: (patientId: number, upload: NewDocument) => {
    const form = new FormData()
    form.append('file', upload.file)
    form.append('doc_type', upload.docType)
    if (upload.documentDate) form.append('document_date', upload.documentDate)
    return request<PatientDocument>(`/patients/${patientId}/documents`, {
      method: 'POST',
      body: form,
    })
  },
  retryDocument: (documentId: number) =>
    post<PatientDocument>(`/documents/${documentId}/retry`),

  /** Approved and corrected facts, one entry per document, oldest first. */
  timeline: (patientId: number) => request<TimelineEntry[]>(`/patients/${patientId}/timeline`),

  // Fact review: staff read; only an assigned clinician decides (others get 403).
  /** Every fact of the patient, by document and then in extraction order. */
  facts: (patientId: number) => request<ReviewFact[]>(`/patients/${patientId}/facts`),
  /** The patient's allergies for the banner: every allergy fact that is not Rejected,
   * the AI-suggested ones included, since hiding an unreviewed penicillin allergy is
   * the worse failure. Read from the facts list today; if `GET /patients/{id}` gains
   * an allergy list, this is the one place to change. */
  allergies: async (patientId: number) =>
    (await api.facts(patientId)).filter((fact) => fact.current.kind === 'allergy' && fact.status !== 'rejected'),
  /** `acknowledgeUnverified` is the clinician's "I checked the original", which a fact
   * that `needs_acknowledgement` must carry (decision `ymarwaha/022`). */
  approveFact: (factId: number, note: string | null = null, acknowledgeUnverified = false) =>
    post<ReviewFact>(`/facts/${factId}/approve`, { note, acknowledge_unverified: acknowledgeUnverified }),
  /** `values` is the whole fact, not only the changed fields. */
  correctFact: (factId: number, values: FactValues, note: string | null = null) =>
    post<ReviewFact>(`/facts/${factId}/correct`, { values, note }),
  rejectFact: (factId: number, note: string | null = null) =>
    post<ReviewFact>(`/facts/${factId}/reject`, { note }),
  /** Undo: the fact waits for review again, Pending, or Unverified when its checks
   * failed. 409 when it already waits. */
  reopenFact: (factId: number, note: string | null = null) =>
    post<ReviewFact>(`/facts/${factId}/reopen`, { note }),
  /** 404 when the page was never read (the document is waiting or failed). */
  pageText: (documentId: number, page: number) =>
    request<PageText>(`/documents/${documentId}/pages/${page}`),

  /** The patient's passages closest in meaning to `query`, closest first. The query
   * goes in the body, so clinical words stay out of URLs and access logs. 503 when the
   * embedding model cannot be reached. */
  search: (patientId: number, query: string) =>
    post<SearchResult[]>(`/patients/${patientId}/search`, { query }),

  // Conflicts: staff read; only an assigned clinician acts (others get 403). Each action
  // needs a note, and a blank one gets 422 with the reason in plain words. Deciding a
  // conflict that is not open, or reopening one that is, gets 409.
  conflicts: (patientId: number) => request<ConflictsView>(`/patients/${patientId}/conflicts`),
  /** `note` says what the clinician decided. */
  resolveConflict: (conflictId: number, note: string) =>
    post<Conflict>(`/conflicts/${conflictId}/resolve`, { note }),
  /** `note` says why it is not a real conflict. */
  dismissConflict: (conflictId: number, note: string) =>
    post<Conflict>(`/conflicts/${conflictId}/dismiss`, { note }),
  /** Puts a resolved or dismissed conflict back to open; `note` says why. */
  reopenConflict: (conflictId: number, note: string) =>
    post<Conflict>(`/conflicts/${conflictId}/reopen`, { note }),

  // The summary: staff read; only an assigned clinician asks for a new one.
  summary: (patientId: number) => request<SummaryView>(`/patients/${patientId}/summary`),
  /** Answers at once; the worker writes it, so read `summary()` until it is done. */
  generateSummary: (patientId: number) =>
    post<SummaryView>(`/patients/${patientId}/summaries`),

  // A patient's portal, as their staff manage it: concerns, hiding, the overview.
  /** The patient's concerns, open ones first. `status` narrows the list. */
  patientConcerns: (patientId: number, status?: ConcernStatus) =>
    request<Concern[]>(`/patients/${patientId}/concerns${status ? `?status=${status}` : ''}`),
  /** Answers an open concern once; 409 when it already has an answer. */
  answerConcern: (concernId: number, answer: string) =>
    post<Concern>(`/concerns/${concernId}/answer`, { answer }),
  /** Hides a document from the patient's portal with a reason, or shows it again. 409
   * when it is already in that state. */
  setPortalVisibility: (documentId: number, hidden: boolean, reason?: string) =>
    post<PatientDocument>(`/documents/${documentId}/portal-visibility`, hidden ? { hidden, reason } : { hidden }),
  patientOverview: (patientId: number) =>
    request<PatientOverviewView>(`/patients/${patientId}/patient-overview`),
  /** Clinicians only. Answers at once; the worker writes it, so read it until it is done. */
  makePatientOverview: (patientId: number) =>
    post<PatientOverviewView>(`/patients/${patientId}/patient-overviews`),
  /** Clinicians only. 409 with the first blocker. */
  approvePatientOverview: (patientId: number, overviewId: number) =>
    post<PatientOverviewView>(`/patients/${patientId}/patient-overviews/${overviewId}/approval`),

  /** The patient portal's calls, for the patient role only (staff get 403). */
  portal: portalApi,
}

/** Where the browser opens one page of a document's original file. Browsers' PDF
 * viewers honour `#page=`; an image ignores it. */
export function documentPageUrl(documentId: number, page: number): string {
  return `${documentFileUrl(documentId)}#page=${page}`
}
