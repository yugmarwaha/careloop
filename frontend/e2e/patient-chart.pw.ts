import { test, expect } from '@playwright/test'

const patient = {
  id: 5, full_name: 'Daniel Reyes', mrn: 'SYN-00005', sex: 'male', age: 58, date_of_birth: '1968-03-02',
  waiting_count: 0, open_conflict_count: 1, reading_document_count: 0, failed_document_count: 0,
  open_concern_count: 0, summary_status: 'ready',
}
const documents = ['discharge.pdf', 'prescription.pdf'].map((filename, index) => ({
  id: index + 1, filename, document_date: index ? '2026-11-12' : '2026-10-01',
  created_at: '2026-11-12T09:00:00Z', status: 'done', doc_type: 'prescription', mime_type: 'application/pdf',
  fact_count: 1, patient_id: 5, uploaded_by_name: 'Demo Clinician', portal_hidden_at: null,
}))
const facts = documents.map(({ id, filename, document_date }) => {
  const current = { kind: 'medication', name: 'Metformin', dose: 500 * id, dose_unit_text: 'mg', fact_date: document_date }
  return {
    id, patient_id: 5, document_id: id, document_filename: filename, status: 'approved', current, drug_class: null, normalized_name: null, correction: null,
    extracted: { ...current, page: 1, quote: 'Metformin ' + current.dose + ' mg' }, problems: [],
    review: { reviewer_name: 'Demo Clinician', reviewed_at: '2026-11-14T09:00:00Z' },
  }
})
const draft = {
  id: 1, created_at: '2026-11-15T09:00:00Z', requested_by_name: 'Demo Clinician',
  out_of_date: false, approved: false, approval_blockers: ['1 possible conflict is still open. Resolve it first.'], dropped_count: 0,
  sentences: facts.map(f => ({ text: 'Your record lists ' + f.extracted.quote + '.', citations: [
    { fact_id: f.id, document_id: f.id, document_filename: f.document_filename, page: 1 },
  ] })),
}
const responses = new Map<string, unknown>([
  ['auth/me', { id: 1, role: 'clinician', full_name: 'Demo Clinician', email: 'demo@clinic.example' }],
  ['patients', [{ ...patient, latest_document_at: draft.created_at, work_previews: {
    conflicts: { issue: 'The doses differ.', source: 'prescription.pdf' },
  } }]],
  ['patients/5/audit', []], ['patients/5/concerns', []],
  ['patients/5/timeline', documents.map((doc, i) => ({
    document_id: doc.id, filename: doc.filename, doc_type: doc.doc_type, date: doc.document_date,
    dated_by: 'document', waiting_count: 0, facts: [{ id: doc.id, kind: 'medication', corrected: false, values: facts[i].current }],
  }))],
  ['documents/1/pages/1', { page: 1, text: 'Discharge: Metformin 500 mg', source: 'pdf_text' }],
  ['patients/5', patient], ['patients/5/facts', facts], ['patients/5/documents', documents],
  ['patients/5/conflicts', { unnormalized_count: 0, conflicts: [
    { id: 1, patient_id: 5, rule: 'C1', status: 'open', decision: null, history: [], facts,
      reasons: ['The doses differ.'], created_at: draft.created_at },
  ] }],
  ['documents/2/pages/1', { page: 1, text: 'Prescription: Metformin 1000 mg', source: 'pdf_text' }],
  ['patients/5/summary', { current: draft, attempt: null }],
  ['patients/5/patient-overview', { current: draft, attempt: null }],
])
for (const width of [390, 1280]) {
  test('compares sources and checks paired evidence at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      const key = new URL(route.request().url()).pathname.slice(5)
      return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
    })
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.goto('/patients/5/conflicts')
    const entries = page.getByRole('group', { name: 'Sources', exact: true }).getByRole('button')
    await expect(entries.first()).toContainText('prescription.pdf')
    await expect(entries.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('mark').first()).toContainText('Metformin 1000 mg')
    await fits()
    await page.getByRole('link', { name: 'Summary', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Medications' })).toBeVisible()
    await page.getByRole('button', { name: /Source 1:/ }).click()
    await expect(page.getByRole('group', { name: 'Source 1' })).toBeInViewport()
    await fits()
    await page.getByRole('link', { name: 'Patient overview' }).click()
    await expect(page.getByRole('region', { name: 'Sources, for staff' }).locator('blockquote').first()).toHaveText('Metformin 500 mg')
    await expect(page.getByRole('button', { name: 'Approve for patient' })).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Review conflicts' })).toHaveAttribute('href', '/patients/5/conflicts')
    await fits()
  })
}
