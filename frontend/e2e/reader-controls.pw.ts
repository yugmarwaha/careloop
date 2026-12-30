import { expect, test, type Page } from '@playwright/test'

const patient = {
  id: 5, full_name: 'Aleksandra Wiśniewska-Kowalczyk', mrn: 'SYN-00005', sex: 'female',
  age: 58, date_of_birth: '1968-03-02', waiting_count: 0, open_conflict_count: 0,
  reading_document_count: 0, failed_document_count: 0, open_concern_count: 1, summary_status: 'none',
}
const file = {
  id: 17, filename: 'Regional_Outpatient_Diagnostic_Laboratory_20261002_approved.pdf',
  document_date: '2026-10-02', created_at: '2026-10-03T10:00:00Z', uploaded_by_name: 'Jo Smith',
  status: 'done', doc_type: 'lab_report', mime_type: 'application/pdf', fact_count: 0,
  patient_id: patient.id, portal_hidden_at: null, portal_hidden_by_name: null, portal_hidden_reason: null,
}
const concern = {
  id: 41, document_id: file.id, document_filename: file.filename, doc_type: file.doc_type,
  fact_id: null, fact_name: null, message: 'Could you check the date on this report?',
  created_at: '2026-10-04T11:00:00Z', status: 'open', answer: null, answered_by_name: null, answered_at: null,
}

async function openReader(page: Page, role: 'nurse' | 'clinician', selected: number) {
  const responses = new Map<string, unknown>([
    ['auth/me', { id: 1, role, full_name: 'Jo Smith', email: 'jo@clinic.example' }],
    ['patients/5', patient], ['patients/5/facts', []], ['patients/5/concerns', [concern]],
    ['patients/5/documents', [file, { ...file, id: 18, filename: 'other.pdf' }]],
    ['documents/17/pages/1', { page: 1, text: 'Report from October 2.', source: 'pdf_text' }],
    ['documents/18/pages/1', { page: 1, text: 'Different report.', source: 'pdf_text' }],
  ])
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const key = new URL(route.request().url()).pathname.slice(5)
    return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
  })
  await page.goto('/patients/5/documents?document=' + selected)
}

test('a nurse checks a different source without losing the inline reply on a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await openReader(page, 'nurse', 18)
  await expect(page.getByText('Different report.')).toBeVisible()
  const answers: unknown[] = []
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/concerns/41/answer', async route => {
    answers.push(route.request().postDataJSON())
    await pending
    await route.fulfill({ json: { ...concern, status: 'answered', ...route.request().postDataJSON(),
      answered_at: '2026-10-05T12:00:00Z', answered_by_name: 'Jo Smith' } })
  })
  const panel = page.getByRole('region', { name: 'Patient concerns' })
  const reply = panel.getByRole('textbox', { name: /Reply about/ })
  const send = panel.getByRole('button', { name: 'Send reply' })
  await reply.fill('   ')
  await send.press('Enter')
  await expect(reply).toBeFocused()
  await expect(reply).toHaveAttribute('aria-invalid', 'true')
  expect(answers).toHaveLength(0)
  const answer = 'We checked the date on the report.'
  await reply.fill(answer)
  await panel.getByRole('button', { name: 'Lab report · ' + file.filename }).press('Enter')
  await expect(page.getByText('Report from October 2.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Documents' }).getByRole('article', { name: file.filename })).toBeFocused()
  await expect(reply).toHaveValue(answer)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await send.press('Enter')
  await expect(panel.getByRole('button', { name: /Sending/ })).toBeDisabled()
  await panel.screenshot({ path: info.outputPath('reply-pending.png') })
  release()
  await expect(panel.getByRole('status')).toBeFocused()
  await expect(reply).toHaveCount(0)
  expect(answers).toEqual([{ answer }])
})

test('a clinician confirms both visibility changes and can retry a refused hide', async ({ page }, info) => {
  await openReader(page, 'clinician', 17)
  const changes: unknown[] = []
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/documents/17/portal-visibility', async route => {
    const body = route.request().postDataJSON()
    changes.push(body)
    if (changes.length === 1) {
      await pending
      await route.fulfill({ status: 503 })
    } else {
      await route.fulfill({ json: body.hidden ? {
        ...file, portal_hidden_at: '2026-10-06T10:00:00Z',
        portal_hidden_by_name: 'Jo Smith', portal_hidden_reason: body.reason,
      } : file })
    }
  })
  const hide = page.getByRole('button', { name: 'Hide from patient · ' + file.filename })
  await hide.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Hide from patient?' })
  await expect(dialog).toContainText(patient.mrn)
  await expect(dialog).toContainText(file.filename)
  const reason = dialog.getByRole('textbox', { name: /Reason/ })
  const confirm = dialog.getByRole('button', { name: 'Hide from patient' })
  await confirm.press('Enter')
  await expect(reason).toBeFocused()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  expect(changes).toHaveLength(0)
  const note = 'Waiting for a corrected report.'
  await reason.fill(note)
  await confirm.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  await dialog.screenshot({ path: info.outputPath('portal-pending.png') })
  release()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(confirm).toBeEnabled()
  await expect(reason).toHaveValue(note)
  await confirm.press('Enter')
  const show = page.getByRole('button', { name: 'Show to patient · ' + file.filename })
  await expect(show).toBeFocused()
  await expect(page.getByText(note, { exact: true })).toBeVisible()
  await show.press('Enter')
  const restore = page.getByRole('dialog', { name: 'Show to patient?' })
  await expect(restore).toContainText(file.filename)
  await page.keyboard.press('Escape')
  await expect(show).toBeFocused()
  expect(changes).toEqual([{ hidden: true, reason: note }, { hidden: true, reason: note }])
  await show.press('Enter')
  await restore.getByRole('button', { name: 'Show to patient' }).press('Enter')
  await expect(hide).toBeFocused()
  await expect(page.getByText(note, { exact: true })).toHaveCount(0)
  expect(changes.slice(2)).toEqual([{ hidden: false }])
})
