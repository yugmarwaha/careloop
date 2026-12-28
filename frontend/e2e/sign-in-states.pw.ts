import { expect, test } from '@playwright/test'

const clinician = { id: 1, email: 'demo@clinic.example', full_name: 'Demo Clinician', role: 'clinician' }
const refused = { status: 401, json: { detail: 'Email or password is incorrect.' } }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill(refused))
  await page.route('**/api/patients', route => route.fulfill({ json: [] }))
})

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`accepted credentials open the dashboard without a timer (motion: ${reducedMotion})`, async ({ page }, info) => {
    await page.route('**/api/patients', route => route.fulfill({ json: [{
      id: 1, full_name: 'Demo Patient', mrn: 'SYN-00001', age: null, sex: null, date_of_birth: null,
      waiting_count: 1, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
      open_concern_count: 0, summary_status: 'none',
    }] }))
    await page.emulateMedia({ reducedMotion })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto('/sign-in')
    await page.getByLabel('Email', { exact: true }).fill(clinician.email)
    await page.getByLabel('Password', { exact: true }).fill('synthetic-password')
    // Hold the response so even a fast machine exercises the pending state.
    let accept!: () => void
    const response = new Promise<void>(resolve => { accept = resolve })
    await page.route('**/api/auth/login', async route => {
      await response
      await route.fulfill({ json: clinician })
    })
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'Signing in…' })).toBeDisabled()
    await page.locator('.sign-in__panel').screenshot({ path: info.outputPath('pending.png'), animations: 'disabled' })
    // Network and React updates can finish, but an artificial success timer cannot.
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
    accept()
    try {
      await expect(page).toHaveURL(/\/patients$/, { timeout: 2000 })
      await expect(page.getByText('Signed in', { exact: true })).toBeVisible({ timeout: 1000 })
    } finally {
      await page.screenshot({ path: info.outputPath('accepted.png'), animations: 'disabled' })
    }
    const toast = page.getByText('Signed in', { exact: true })
    await expect(page.getByRole('rowheader')).toContainText('Demo Patient')
    const add = await page.getByRole('button', { name: 'Add patient' }).boundingBox()
    const notice = await page.locator('.sign-in-toast').boundingBox()
    expect(notice!.y).toBeGreaterThan(add!.y + add!.height)
    await page.setViewportSize({ width: 320, height: 640 })
    const dismiss = page.getByRole('button', { name: 'Dismiss notification' })
    await expect(dismiss).toBeInViewport({ ratio: 1 })
    await expect(toast).toBeInViewport({ ratio: 1 })
    await dismiss.focus()
    await page.clock.fastForward(2999)
    await expect(toast).toBeVisible()
    await page.clock.fastForward(1)
    await expect(toast).toHaveCount(0)
    await expect(page.getByRole('main')).toBeFocused()
  })
}

for (const wrong of ['email', 'password']) {
  test(`wrong ${wrong} shows one persistent error and allows retry`, async ({ page }, info) => {
    await page.route('**/api/auth/login', route => route.fulfill(refused))
    await page.goto('/sign-in')
    const email = page.getByLabel('Email', { exact: true })
    const password = page.getByLabel('Password', { exact: true })
    const address = wrong === 'email' ? 'unknown@clinic.example' : clinician.email
    await email.fill(address)
    await password.fill(wrong === 'password' ? 'typo' : 'synthetic-password')
    await page.getByRole('button', { name: 'Show password' }).click()
    await page.getByRole('button', { name: 'Sign in' }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toHaveText("That email and password don't match. Try again.")
    await expect(email).toHaveValue(address)
    await expect(password).toHaveValue('')
    await expect(password).toHaveAttribute('type', 'password')
    await expect(password).toBeFocused()
    await expect(password).toHaveAccessibleDescription(await alert.innerText())
    await page.locator('.sign-in__panel').screenshot({ path: info.outputPath('refused.png'), animations: 'disabled' })
    await expect(page.locator('form .lucide-circle-alert')).toHaveCount(1, { timeout: 1000 })
    await email.fill(clinician.email)
    await password.fill('synthetic-password')
    await expect(alert).toHaveCount(0)
    await page.route('**/api/auth/login', route => route.fulfill({ json: clinician }))
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/patients$/)
  })
}

test('a service outage does not mark credentials as incorrect', async ({ page }, info) => {
  await page.route('**/api/auth/login', route => route.fulfill({ status: 502, body: 'Bad Gateway' }))
  await page.goto('/sign-in')
  await page.getByLabel('Email', { exact: true }).fill(clinician.email)
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('server is not answering')
  await expect(page.locator('input[aria-invalid="true"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  await page.locator('.sign-in__panel').screenshot({ path: info.outputPath('outage.png') })
})

test('a malformed email is stopped before sending credentials', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/auth/login', route => {
    attempts++
    return route.fulfill(refused)
  })
  await page.goto('/sign-in')
  const email = page.getByLabel('Email', { exact: true })
  await email.fill('missing-at-sign')
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(email).toBeFocused()
  await expect(page.locator('input[type=email]:invalid')).toHaveCount(1)
  expect(attempts).toBe(0)
})
