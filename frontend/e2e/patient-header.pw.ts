import { expect, test } from '@playwright/test'

test('search stays usable in the responsive directory with legacy rail preferences', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('careloop.rail', 'expanded')
    localStorage.setItem('careloop.railWidth', '360')
  })
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: 1, email: 'demo@clinic.example', full_name: 'Demo Clinician', role: 'clinician',
  } }))
  await page.route('**/api/patients', route => route.fulfill({ json: [{
    id: 1, full_name: 'Demo Patient', mrn: 'SYN-00001', age: null, sex: null, date_of_birth: null,
    waiting_count: 0, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
    open_concern_count: 0, summary_status: 'none',
  }] }))
  await page.goto('/patients?view=all')
  const input = page.getByRole('main').getByRole('searchbox')
  await expect(input).toBeVisible()
  const writable = await input.evaluate(el => {
    const style = getComputedStyle(el)
    return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })
  expect(writable).toBeGreaterThanOrEqual(180)
  await page.keyboard.press('/')
  await expect(input).toBeFocused()
  await input.fill('SYN-00001')
  await expect(page.getByRole('rowheader')).toContainText('Demo Patient')
})

test('secondary counts stay readable without horizontal scrolling at double text size', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 830 })
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: 1, email: 'demo@clinic.example', full_name: 'Demo Clinician', role: 'clinician',
  } }))
  await page.route('**/api/patients', route => route.fulfill({ json: [{
    id: 1, full_name: 'Aleksandra Wiśniewska-Kowalczyk', mrn: 'NORTHWESTCLINICARCHIVE2026000000',
    age: null, sex: null, date_of_birth: null, waiting_count: 1284, open_conflict_count: 1,
    failed_document_count: 0, reading_document_count: 0, open_concern_count: 0, summary_status: 'none',
  }] }))
  await page.goto('/patients?view=all')
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  await expect(page.getByRole('rowheader')).toContainText('Aleksandra')
  await expect(page.locator('.need:not(.need--full) .need__words')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400)
})
