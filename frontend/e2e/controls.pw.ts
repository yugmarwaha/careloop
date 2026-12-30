import { expect, test, type Page } from '@playwright/test'

// Shared controls (components.css, Select, DateInput). These sizes hold on every screen.

const signIn = (page: Page, role: string) => page.route('**/api/auth/me', route => route.fulfill({
  json: { id: 1, email: 'demo@clinic.example', full_name: 'Demo User', role, is_active: true },
}))

test('a dropdown keeps its size for every choice and opens beside itself', async ({ page }) => {
  await signIn(page, 'clinician')
  await page.route('**/api/patients', route => route.fulfill({ json: [{
    id: 1, full_name: 'Demo Patient', mrn: 'SYN-00001', age: null, sex: null, date_of_birth: null,
    waiting_count: 2, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
    open_concern_count: 0, summary_status: 'none',
  }] }))
  await page.goto('/patients')
  const dropdowns = page.locator('main select')
  await expect(dropdowns.first()).toBeVisible()
  await page.getByRole('button', { name: /Demo User/ }).click()
  const language = page.getByLabel('Language')
  const spare = await language.evaluate(el => {
    const width = el.getBoundingClientRect().width
    el.style.width = 'max-content'
    const needed = el.getBoundingClientRect().width
    el.style.width = ''
    return width - needed
  })
  expect(spare).toBeLessThan(1) // no wider than its longest option
  await expect(language).toHaveCSS('display', /grid/)
  await page.keyboard.press('Escape')
  for (const dropdown of await dropdowns.all()) {
    const before = (await dropdown.boundingBox())!
    // Choose as a person does: a value set by script is measured before its label changes.
    for (const index of (await dropdown.locator('option').all()).keys()) {
      await dropdown.click()
      const option = dropdown.locator('option').nth(index)
      const list = (await option.boundingBox())!
      expect(list.y >= before.y + before.height || list.y + list.height <= before.y).toBe(true)
      await option.click()
      expect(await dropdown.boundingBox()).toEqual(before)
    }
  }
})

test('buttons side by side are the same height', async ({ page }) => {
  await signIn(page, 'admin')
  await page.route('**/api/admin/users', route => route.fulfill({ json: [
    { id: 1, email: 'demo@clinic.example', full_name: 'Demo User', role: 'admin', is_active: true },
  ] }))
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Add user' }).click()
  const cancel = (await page.getByRole('button', { name: 'Cancel' }).boundingBox())!
  const create = (await page.getByRole('button', { name: 'Create user' }).boundingBox())!
  expect([create.height, create.y]).toEqual([cancel.height, cancel.y])
})

test('the calendar picks a birth year directly and Escape leaves the dialog open', async ({ page }) => {
  await signIn(page, 'clinician')
  await page.route('**/api/patients', route => route.fulfill({ json: [] }))
  await page.goto('/patients')
  await page.getByRole('button', { name: 'Add patient' }).click()
  const form = page.getByRole('dialog', { name: 'Create patient' })
  await form.getByRole('button', { name: 'Choose a date' }).click()
  await form.getByLabel('Year').selectOption('1962')
  await form.getByLabel('Month').selectOption({ label: 'September' })
  await form.getByRole('button', { name: 'Monday, September 17, 1962' }).click()
  await expect(form.getByLabel('Date of birth')).toHaveValue('1962-09-17')
  await form.getByRole('button', { name: 'Choose a date' }).click()
  await page.keyboard.press('Escape')
  await expect(form.getByRole('grid')).toHaveCount(0)
  await expect(form).toBeVisible()
})

test('an invalid field keeps its amber edge', async ({ page }) => {
  await signIn(page, 'clinician')
  await page.route('**/api/patients', route => route.fulfill({ json: [] }))
  await page.goto('/patients')
  await page.getByRole('button', { name: 'Add patient' }).click()
  const field = page.getByRole('dialog', { name: 'Create patient' }).getByRole('textbox').first()
  await field.evaluate(el => el.setAttribute('aria-invalid', 'true'))
  const amber = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.color = 'var(--color-caution-border)'
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  })
  await expect(field).toHaveCSS('border-top-color', amber)
})
