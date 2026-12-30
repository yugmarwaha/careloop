import { expect, test, type Page } from '@playwright/test'

// Shared controls (components.css, Select, DateInput). These sizes hold on every screen.

const signIn = (page: Page, role: string) => page.route('**/api/auth/me', route => route.fulfill({
  json: { id: 1, email: 'demo@clinic.example', full_name: 'Demo User', role, is_active: true },
}))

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
