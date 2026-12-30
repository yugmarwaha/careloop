import { expect, test } from '@playwright/test'

test('My health shows one category on a phone and prints all five with the approved overview', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const patient = { id: 6, full_name: 'Aleksandra Wiśniewska-Kowalczyk', email: 'demo@patient.example', role: 'patient' }
  const medicine = {
    fact_id: 1, kind: 'medication', name: 'Hydrochlorothiazide', document_id: 1, document_date: '2026-10-02',
    page: 1, doc_type: 'prescription', dose: 25, dose_unit_text: 'mg', verification: 'verified',
    verified_by_name: 'Christopher Alexander Montgomery III', quote: 'Hydrochlorothiazide 25 mg',
  }
  const answers = {
    '/api/auth/me': patient,
    '/api/portal/me': {
      full_name: patient.full_name, date_of_birth: '1961-03-02', mrn: 'SYN-00412',
      counts: { verified: 1, not_yet_verified: 0 },
    },
    '/api/portal/overview': {
      sentences: ['Your records list hydrochlorothiazide.'],
      approved_by_name: 'Dr. Priya Nair', approved_at: '2026-12-04T10:00:00Z',
    },
    '/api/portal/record': {
      medicines: [medicine], stopped_medicines: [], allergies: [], conditions: [], test_results: [],
    },
    '/api/portal/concerns': [],
  }
  for (const [path, json] of Object.entries(answers)) {
    await page.route('**' + path, route => route.fulfill({ json }))
  }
  await page.goto('/portal/health')
  await expect(page.getByRole('region', { name: 'Medicines' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Categories' }).getByRole('button')).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: 'Test results 0' }).press('Enter')
  await expect(page.getByRole('region', { name: 'Test results' })).toBeVisible()
  await expect(page.getByText(medicine.name, { exact: true })).toBeHidden()

  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5)
  await expect(page.getByText(medicine.name, { exact: true })).toBeVisible()
  await expect(page.getByText(/born 2 Mar 1961/)).toBeVisible()
  await expect(page.getByText('Your records list hydrochlorothiazide.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
})
