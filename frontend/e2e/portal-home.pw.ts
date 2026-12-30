import { expect, test } from '@playwright/test'

test('a patient retries Home and opens Updates and Documents by keyboard on a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const patient = { id: 8, full_name: 'Aleksandra Wiśniewska-Kowalczyk', email: 'demo@patient.example', role: 'patient' }
  const file = {
    id: 42, filename: 'Regional_Outpatient_Diagnostic_Laboratory_20261002_approved.pdf',
    doc_type: 'lab_report', document_date: '2026-10-02', dated_by: 'document',
    added_at: '2026-10-03T00:00:00Z', added_by_name: 'Christopher Alexander Montgomery III',
    added_by_role: 'clinician', state: 'checking', open_concern: false,
  }
  const answers = {
    '/api/auth/me': patient,
    '/api/portal/me': {
      full_name: patient.full_name, date_of_birth: '1961-03-02', mrn: 'SYN-00412',
      counts: { verified: 0, not_yet_verified: 0 }, care_team: [],
      open_concern_count: 0, answered_concern_count: 1,
    },
    '/api/portal/overview': null,
    '/api/portal/record': { allergies: [] },
  }
  for (const [path, json] of Object.entries(answers)) {
    await page.route('**' + path, route => route.fulfill({ json }))
  }
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let available = false
  await page.route('**/api/portal/documents', async route => {
    if (!available) {
      await pending
      await route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable.' } })
    } else await route.fulfill({ json: [file] })
  })
  await page.goto('/portal')
  await expect(page.locator('.state-message__skeleton')).toBeVisible()
  await page.screenshot({ path: info.outputPath('home-loading.png') })
  release()
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  await page.screenshot({ path: info.outputPath('home-error.png') })
  available = true
  await retry.press('Enter')
  await expect(page.getByRole('button', { name: 'Health', pressed: true })).toBeVisible()
  const updates = page.getByRole('button', { name: 'Updates' })
  await updates.press('Enter')
  await expect(updates).toBeFocused()
  await expect(updates).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Hello, ' + patient.full_name })).toBeVisible()
  const original = '/api/portal/documents/42/file'
  await expect(page.getByRole('link', { name: /Lab report/ })).toHaveAttribute('href', original)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('link', { name: 'All documents' }).press('Enter')
  const card = page.getByRole('article')
  await expect(card.getByRole('link', { name: file.filename })).toHaveAttribute('href', original)
  await expect(card.getByRole('button', { name: 'Something looks wrong with ' + file.filename })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: info.outputPath('documents-phone.png'), fullPage: true })
})

test('document concerns preserve the draft and send only after review', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 570 })
  const filename = 'Regional_Outpatient_Diagnostic_Laboratory_20261002_approved.pdf'
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: 8, full_name: 'Jo West', email: 'demo@patient.example', role: 'patient',
  } }))
  await page.route('**/api/portal/documents', route => route.fulfill({ json: [{
    id: 42, filename, doc_type: 'lab_report', document_date: '2026-10-02', dated_by: 'document',
    added_by_name: 'Jo Smith', added_by_role: 'nurse', state: 'checking', open_concern: false,
  }] }))
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  const requests: unknown[] = []
  await page.route('**/api/portal/concerns', async route => {
    requests.push(route.request().postDataJSON())
    await pending
    await route.fulfill({ status: 201, json: { document_id: 42, created_at: '2026-12-04T10:00:00Z' } })
  })
  await page.goto('/portal/documents')
  const trigger = page.getByRole('button', { name: 'Something looks wrong with ' + filename })
  await trigger.press('Enter')
  const box = page.getByRole('textbox')
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('This is not my document.')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await box.fill('Please check this date.')
  const review = page.getByRole('button', { name: 'Review message' })
  await review.click()
  await expect(page.getByRole('heading', { name: 'Review your message' })).toBeFocused()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(filename)
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Edit message' }).click()
  await expect(box).toHaveValue('Please check this date.')
  await review.click()
  expect(requests).toHaveLength(0)
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('concern-sending.png') })
  finish()
  await expect(page.getByText(/You told the clinic about this on/)).toBeFocused()
  expect(requests).toEqual([{ document_id: 42, message: 'Please check this date.' }])
})
