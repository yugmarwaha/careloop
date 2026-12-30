import { expect, test } from '@playwright/test'

const admin = { id: 1, email: 'admin@example.test', full_name: 'Ada Lee', role: 'admin', is_active: true }
const nurse = { id: 2, email: 'jo@example.test', full_name: 'Jo Fox', role: 'nurse', is_active: true }
const patient = { id: 7, full_name: 'María Cruz', mrn: 'SYN-007', date_of_birth: null }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: admin }))
})

test('inline creation retains focus and prevents duplicate requests on a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 760 })
  let release!: () => void
  const saving = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/users', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [admin] })
    await saving
    await route.fulfill({ status: 201, json: nurse })
  })
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Add user' }).click()
  const name = page.getByLabel(/^Full name/)
  await expect(name).toBeFocused()
  await name.fill(nurse.full_name)
  await page.getByLabel(/^Email/).fill(nurse.email)
  await page.getByLabel(/^Initial password/).fill('synthetic-password')
  await page.getByRole('button', { name: 'Create user' }).click()
  await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('creating.png') })
  release()
  await expect(page.getByRole('status')).toContainText('User created')
  await expect(page.getByRole('region', { name: 'Account details' })).toContainText(nurse.email)
  await expect(page.getByRole('button', { name: 'Add user' })).toBeFocused()
})

test('a grant waits for known assignments and server acknowledgement', async ({ page }, info) => {
  let loaded!: () => void
  let saved!: () => void
  const loading = new Promise<void>(resolve => { loaded = resolve })
  const saving = new Promise<void>(resolve => { saved = resolve })
  await page.route('**/api/admin/users', route => route.fulfill({ json: [admin, nurse] }))
  await page.route('**/api/admin/patients', route => route.fulfill({ json: [patient] }))
  await page.route('**/api/admin/patients/7/assignments', async route => {
    const grant = route.request().method() === 'POST'
    await (grant ? saving : loading)
    await route.fulfill({ json: grant ? { user_id: nurse.id } : [] })
  })
  await page.goto('/admin/access')
  const grant = page.getByRole('button', { name: /^Grant access/ })
  await expect(page.getByRole('table')).toContainText('Loading assignments')
  await expect(grant).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('assignments-loading.png') })
  loaded()
  await grant.click()
  await expect(grant).toHaveAttribute('aria-busy', 'true')
  await page.screenshot({ path: info.outputPath('granting.png') })
  saved()
  const assigned = page.getByRole('button', { name: /^Remove access/ })
  await expect(assigned).toBeFocused()
  await assigned.press('Enter')
  await expect(page.getByRole('dialog')).toContainText(patient.mrn)
  await page.keyboard.press('Escape')
  await expect(assigned).toBeFocused()
})

test('long duplicate names leave room for assignments and confirmation on phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const users = [2, 3].map(id => ({
    ...nurse, id, full_name: 'A'.repeat(200), email: `n${id}@${'x'.repeat(180)}.test`,
  }))
  await page.route('**/api/admin/users', route => route.fulfill({ json: users }))
  await page.route('**/api/admin/patients', route => route.fulfill({ json: [patient] }))
  await page.route('**/api/admin/patients/7/assignments', route => route.fulfill({ json: [{ user_id: 2 }] }))
  await page.goto('/admin/access')
  const remove = page.getByRole('button', { name: /^Remove access/ })
  await expect(remove).toBeInViewport()
  await remove.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(users[0].email)
  await expect(dialog.getByRole('button', { name: 'Remove access' })).toBeInViewport({ ratio: 1 })
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
})

for (const [width, rail, language] of [
  [1600, 'default', 'en'], [1440, 'collapsed', 'en'], [1170, '360', 'es'], [390, 'default', 'en'], [320, 'default', 'es'],
] as const) {
  test(`admin pages share an origin at ${width}px with ${rail} rail in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(({ rail, language }) => {
      localStorage.setItem('careloop.language', language)
      if (rail === 'collapsed') localStorage.setItem('careloop.rail', rail)
      if (rail === '360') localStorage.setItem('careloop.railWidth', rail)
    }, { rail, language })
    let release!: () => void
    const waiting = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/admin/users', async route => {
      await waiting
      await route.fulfill({ json: [admin, nurse] })
    })
    await page.route('**/api/admin/patients', route => route.fulfill({ json: [patient] }))
    await page.route('**/api/admin/patients/7/assignments', route => route.fulfill({ json: [] }))
    await page.route('**/api/audit?*', route => route.fulfill({ json: Array.from({ length: 51 }, (_, i) => ({
      id: 51 - i, created_at: '2026-04-05T10:00:00Z', action: 'user.created', actor_name: admin.full_name,
    })) }))
    const geometry = (selector: string) => page.locator(selector).evaluate(async element => {
      await document.fonts.ready
      const { x, y, width } = element.getBoundingClientRect()
      return { x, y, width }
    })
    await page.goto('/admin')
    const title = await geometry('main h1')
    const action = await geometry('.users-head > button')
    release()
    const panel = await geometry('.users-columns')
    expect(await geometry('.users-head > button')).toEqual(action)
    const railPosition = await geometry('.app-rail')
    const linkOffsets = () => page.locator('.app-rail__item').evaluateAll(links =>
      links.map(link => (link as HTMLElement).offsetLeft))
    const offsets = await linkOffsets()
    for (const [path, selector] of [
      ['/admin/access', '.access-card'], ['/admin/audit', '.audit-controls'],
      ['/admin', '.users-columns'], ['/account', '.account-page__grid'],
    ]) {
      if (path === '/account') {
        await page.locator('.account__button').click()
        await page.locator('a[href="/account"]').click()
      } else {
        await page.locator(`.app-rail a[href="${path}"]`).click()
      }
      const body = await geometry(selector)
      const heading = await geometry('main h1')
      expect(heading.x).toBeCloseTo(title.x, 0)
      expect(heading.y).toBeCloseTo(title.y, 0)
      expect(body.x).toBeCloseTo(panel.x, 0)
      expect(body.width).toBeCloseTo(panel.width, 0)
      if (width !== 320) expect(body.y).toBeCloseTo(panel.y, 0)
      expect(await geometry('.app-rail')).toEqual(railPosition)
      expect(await linkOffsets()).toEqual(offsets)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  })
}
