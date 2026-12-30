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

  await page.setViewportSize({ width: 1280, height: 800 })
  const rail = page.getByRole('banner')
  const worklist = await rail.getByRole('link', { name: 'Worklist' }).boundingBox()
  const patients = await rail.getByRole('link', { name: 'Patients' }).boundingBox()
  expect(patients!.y).toBeGreaterThanOrEqual(worklist!.y + worklist!.height)
  const title = await page.getByRole('heading', { level: 1 }).boundingBox()
  expect(worklist!.x + worklist!.width).toBeLessThan(title!.x)
  const search = await input.boundingBox()
  const add = await page.getByRole('button', { name: 'Add patient' }).boundingBox()
  expect(search!.x).toBeGreaterThan(title!.x + title!.width)
  expect(search!.x + search!.width).toBeLessThan(add!.x)
  expect(Math.abs(search!.y + search!.height / 2 - title!.y - title!.height / 2)).toBeLessThan(2)
  await page.getByRole('button', { name: 'Save Demo Patient' }).click()
  const count = rail.getByRole('link', { name: 'Saved' }).getByText('1', { exact: true })
  await expect(count).toBeVisible()
  const toggle = rail.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ })
  await toggle.click()
  await expect(count).toBeHidden()
  await toggle.click()
  await expect(count).toBeVisible()
  await rail.getByRole('button', { name: /Demo Clinician/ }).click()
  await expect(page.getByRole('button', { name: 'Log out' })).toBeInViewport()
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

for (const view of ['saved', 'worklist']) {
  test(`empty ${view} clears the header and keeps content inside the card`, async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({ json: {
      id: 1, email: 'demo@clinic.example', full_name: 'Demo Clinician', role: 'clinician',
    } }))
    await page.route('**/api/patients', route => route.fulfill({ json: [{
      id: 1, full_name: 'Demo Patient', mrn: 'SYN-00001', age: null, sex: null, date_of_birth: null,
      waiting_count: 0, open_conflict_count: 0, failed_document_count: 0, reading_document_count: 0,
      open_concern_count: 0, summary_status: 'ready',
    }] }))
    await page.goto(view === 'saved' ? '/patients?view=saved' : '/patients')
    const action = page.getByRole('main').getByRole('link', { name: 'All patients' })
    await expect(action).toBeVisible()
    for (const width of [1150, 390]) {
      await page.setViewportSize({ width, height: 840 })
      const card = (await page.locator('.rounds-sheet').boundingBox())!
      const header = (await page.locator('.rounds-hero').boundingBox())!
      const title = (await page.locator('.state-message__title').boundingBox())!
      const button = (await action.boundingBox())!
      expect(card.y - header.y - header.height).toBeGreaterThanOrEqual(16)
      expect(Math.min(title.y - card.y, title.x - card.x, card.x + card.width - title.x - title.width,
        card.y + card.height - button.y - button.height)).toBeGreaterThanOrEqual(16)
    }
  })
}

test('the chart reserves the initials before patient identity loads', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: 1, email: 'demo@clinic.example', full_name: 'Demo Clinician', role: 'clinician',
  } }))
  await page.route('**/api/patients/5/*', route => route.fulfill({ json: [] }))
  await page.route('**/api/patients/5', async route => {
    await pending
    await route.fulfill({ json: {
      id: 5, full_name: 'Jo Lee', mrn: 'SYN-005', age: 50, sex: null, date_of_birth: null,
      waiting_count: 0, reading_document_count: 0, failed_document_count: 0,
      open_conflict_count: 0, open_concern_count: 0, summary_status: 'none',
    } })
  })
  await page.goto('/patients/5/documents')
  const title = page.locator('.patient-header h1')
  await expect(title).toHaveText('Patient')
  const initial = (await title.boundingBox())!
  release()
  await expect(title).toHaveText('Jo Lee')
  expect((await title.boundingBox())!.x).toBeCloseTo(initial.x, 0)
})
