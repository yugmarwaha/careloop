import { expect, test, type Route } from '@playwright/test'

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

// Saving, failing and validating may add words, but must never move what the reader uses.
for (const width of [900, 1060, 1280, 1440]) {
  for (const language of ['en', 'es']) {
    test(`admin controls stay put through every result at ${width}px in ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript(value => localStorage.setItem('careloop.language', value), language)
      let status = 503
      let release = () => {}
      let gate = Promise.resolve()
      const hold = () => { gate = new Promise(resolve => { release = resolve }) }
      const answer = (json: object, ok = 200) => async (route: Route) => {
        await gate
        await route.fulfill(status === 503 ? { status, json: { detail: 'Unavailable' } } : { status: ok, json })
      }
      const added = { ...nurse, id: 3, full_name: 'Zoe Hall', email: 'zoe@example.test' }
      const create = answer(added, 201)
      await page.route('**/api/admin/users', route =>
        route.request().method() === 'POST' ? create(route) : route.fulfill({ json: [admin, nurse] }))
      const grant = answer({ user_id: nurse.id }, 201)
      await page.route('**/api/admin/patients', route => route.fulfill({ json: [patient] }))
      await page.route('**/api/admin/patients/7/assignments', route =>
        route.request().method() === 'POST' ? grant(route) : route.fulfill({ json: [] }))
      await page.route('**/api/auth/password', answer({}))
      const boxes = (selector: string) => page.locator(selector).evaluateAll(async nodes => {
        await document.fonts.ready
        return nodes.map(node => {
          const { x, y, width } = node.getBoundingClientRect()
          return [x, y, width].map(Math.round)
        })
      })
      const alert = page.getByRole('alert')

      await page.goto('/admin')
      const list = await boxes('.users-list')
      await page.locator('.users-main').click()
      const form = '.users-detail input, .users-detail select, .users-actions button'
      const users = await boxes(form)
      const submit = page.locator('form [type=submit]')
      for (const [field, value] of [['full_name', added.full_name], ['email', added.email], ['password', 'synthetic-password']]) {
        await submit.click()
        await expect(page.locator('.field__error')).toBeVisible()
        expect(await boxes(form)).toEqual(users)
        await page.locator(`[name=${field}]`).fill(value)
      }
      hold()
      await submit.click()
      await expect(submit).toBeDisabled()
      expect(await boxes(form)).toEqual(users)
      release()
      await expect(alert).toBeVisible()
      expect(await boxes(form)).toEqual(users)
      status = 200
      hold()
      await submit.click()
      await expect(submit).toBeDisabled()
      release()
      await expect(page.locator('.admin-toast')).toContainText(added.full_name)
      expect(await boxes('.users-list')).toEqual(list)

      status = 503
      await page.goto('/admin/access')
      const cell = page.locator('.access-grid td button')
      await expect(cell).toBeVisible()
      const matrix = '.access-card, .access-grid th'
      const access = await boxes(matrix)
      hold()
      await cell.click()
      await expect(cell).toHaveAttribute('aria-busy', 'true')
      expect(await boxes(matrix)).toEqual(access)
      release()
      await expect(alert).toBeVisible()
      expect(await boxes(matrix)).toEqual(access)
      await alert.getByRole('button').click()
      status = 200
      hold()
      await cell.click()
      await expect(cell).toHaveAttribute('aria-busy', 'true')
      release()
      await expect(page.locator('.admin-toast')).toContainText(patient.full_name)
      expect(await boxes(matrix)).toEqual(access)

      status = 503
      await page.goto('/account')
      const controls = '.account-page input:not([type=hidden]), .account-page__submit button'
      const account = await boxes(controls)
      for (const [field, value] of [['current', 'synthetic-current'], ['next', 'synthetic-password'], ['again', 'synthetic-password']]) {
        await submit.click()
        await expect(page.locator('.field__error')).toBeVisible()
        expect(await boxes(controls)).toEqual(account)
        await page.locator(`[name=${field}]`).fill(value)
      }
      hold()
      await submit.click()
      await expect(submit).toBeDisabled()
      expect(await boxes(controls)).toEqual(account)
      release()
      await expect(alert).toBeVisible()
      expect(await boxes(controls)).toEqual(account)
      status = 200
      hold()
      await submit.click()
      await expect(submit).toBeDisabled()
      release()
      await expect(page.locator('.account-page__status')).not.toBeEmpty()
      expect(await boxes(controls)).toEqual(account)
    })
  }

  test(`the audit log keeps record numbers whole and its place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/audit?*', async route => {
      const older = route.request().url().includes('before_id')
      if (older) await gate
      await route.fulfill({ json: Array.from({ length: older ? 9 : 51 }, (_, i) => ({
        id: (older ? 9 : 60) - i, created_at: '2026-04-05T10:00:00Z', actor_name: admin.full_name,
        action: older ? 'patient_overview.generated' : 'user.assigned', user_name: nurse.full_name,
        patient_name: 'María de los Ángeles Fernández-Villaverde', patient_mrn: 'SYN-00008',
      })) })
    })
    await page.goto('/admin/audit')
    const numbers = page.locator('.audit-card').getByText('SYN-00008', { exact: true })
    await expect(numbers).toHaveCount(50)
    expect(await numbers.evaluateAll(nodes => nodes.every(node => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getClientRects().length === 1
    }))).toBe(true)
    const more = page.locator('.audit-more button')
    await more.scrollIntoViewIfNeeded()
    const place = () => page.locator('.audit-controls > *, .audit-card tr:nth-child(-n + 50)')
      .evaluateAll(nodes => nodes.slice(0, 50).map(node => {
        const { x, y, width } = node.getBoundingClientRect()
        return [x, y, width].map(Math.round)
      }))
    const before = await place()
    await more.click()
    await expect(more).toHaveAttribute('aria-disabled', 'true')
    expect(await place()).toEqual(before)
    release()
    await expect(numbers).toHaveCount(59)
    expect(await place()).toEqual(before)
  })
}
