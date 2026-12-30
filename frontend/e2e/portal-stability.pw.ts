import { expect, test, type Locator } from '@playwright/test'

const patient = { id: 8, full_name: 'Aleksandra Wiśniewska-Kowalczyk', email: 'demo@patient.example', role: 'patient' }
const item = (fact_id: number, verification: string) => ({
  fact_id, kind: 'medication', name: 'Hydrochlorothiazide', document_id: 1, document_date: '2026-10-02',
  page: 1, doc_type: 'discharge_summary', dose: 25, dose_unit_text: 'mg', verification,
  verified_by_name: 'Priya Nair', quote: 'Hydrochlorothiazide 25 mg', open_concern: false,
})
// The longest refusal the server gives.
const refusal = 'You have sent 20 messages in the last 24 hours, the most allowed. Try again tomorrow, or call your clinic.'

for (const [width, height] of [[320, 570], [390, 844], [412, 900], [900, 900], [1060, 900], [1280, 900], [1440, 900]]) {
  for (const language of ['en', 'es']) {
    test(`portal controls keep their place at ${width}px in ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.addInitScript(value => localStorage.setItem('careloop.language', value), language)
      const answers = {
        'auth/me': patient,
        'portal/me': {
          ...patient, date_of_birth: '1961-03-02', mrn: 'SYN-00412', care_team: [],
          counts: { verified: 1, not_yet_verified: 1 }, open_concern_count: 0, answered_concern_count: 0,
        },
        'portal/overview': null,
        'portal/record': {
          medicines: [item(1, 'verified'), item(2, 'not_yet_verified')],
          stopped_medicines: [], allergies: [], conditions: [], test_results: [],
        },
        'portal/documents': [1, 2].map(id => ({
          id, filename: `SYN-${id}.pdf`, doc_type: 'lab_report', document_date: '2026-10-02', dated_by: 'document',
          added_at: '2026-10-03T00:00:00Z', added_by_name: 'Jo Smith', added_by_role: 'nurse', state: 'checking',
          open_concern: false,
        })),
      }
      for (const [path, json] of Object.entries(answers)) {
        await page.route('**/api/' + path, route => route.fulfill({ json }))
      }
      let refuse = true
      // Set before each send, so the answer waits until the sending state is measured.
      let gate = Promise.resolve()
      const hold = () => {
        let release!: () => void
        gate = new Promise(resolve => { release = resolve })
        return release
      }
      await page.route('**/api/portal/concerns', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: [] })
        await gate
        await route.fulfill(refuse
          ? { status: 429, json: { detail: refusal } }
          : { status: 201, json: { id: 9, fact_id: null, document_id: 1, created_at: '2026-12-30T10:00:00Z' } })
      })
      const boxes = (targets: Locator) => targets.evaluateAll(nodes => nodes.map(node => {
        const { x, y, width: w, height } = node.getBoundingClientRect()
        return [x, y + scrollY, w, height].map(Math.round)
      }))

      await page.goto('/portal')
      const foot = page.locator('.portal-overview__foot')
      await expect(foot).toBeVisible()
      const art = await page.locator('.portal-art').boundingBox()
      if (art) expect(art.y + art.height).toBeLessThanOrEqual((await foot.boundingBox())!.y)

      await page.goto('/portal/health')
      const filters = page.locator('.health-filter label')
      await expect(filters).toHaveCount(3)
      await page.evaluate(() => document.fonts.ready)
      const filterBoxes = await boxes(filters)
      for (const index of [1, 2, 0]) {
        await filters.nth(index).click()
        expect(await boxes(filters)).toEqual(filterBoxes)
      }

      for (const [path, list] of [
        ['health', '.health-section:not([hidden]) .portal-items > li'], ['documents', '.portal-document'],
      ]) {
        refuse = true
        await page.goto('/portal/' + path)
        const cards = page.locator(list)
        await expect(cards).toHaveCount(2)
        await page.evaluate(() => document.fonts.ready)
        const cardBoxes = await boxes(cards)
        await cards.first().getByRole('button').click()
        const dialog = page.getByRole('dialog')
        await expect(dialog).toBeVisible()
        // Reduced motion is on, so the dialog opens at its final size.
        const parts = dialog.locator('h2, .concern-form__target, textarea, .concern-form__review, .concern-form__actions button')
        const box = dialog.getByRole('textbox')
        const [secondary, primary] = [0, 1].map(index => dialog.locator('.concern-form__actions button').nth(index))
        await dialog.evaluate(node => { node.scrollTop = 0 })
        const opened = await boxes(parts)
        const still = async () => {
          await dialog.evaluate(node => { node.scrollTop = 0 })
          expect(await boxes(parts)).toEqual(opened)
        }
        await box.fill('')
        await primary.click()
        await expect(dialog.locator('.field__error')).toBeVisible()
        await still()
        await box.fill('Check this.')
        await primary.click()
        await expect(box).toBeHidden()
        await still()
        await secondary.click()
        await still()
        // A message at the limit grows the dialog down: nothing above its end may move.
        await box.fill('Check this. '.repeat(83))
        await primary.click()
        await expect(box).toBeHidden()
        const above = (all: number[][]) => all.slice(0, 2).concat(all.slice(2).map(([x, , w]) => [x, w]))
        await dialog.evaluate(node => { node.scrollTop = 0 })
        expect(above(await boxes(parts))).toEqual(above(opened))
        await secondary.click()
        await box.fill('Check this.')
        await still()
        let release = hold()
        await primary.click()
        await primary.click()
        await expect(primary).toBeDisabled()
        await still()
        release()
        await expect(dialog.getByText(refusal)).toBeVisible()
        await still()
        refuse = false
        release = hold()
        await primary.click()
        await primary.click()
        await expect(primary).toBeDisabled()
        release()
        await expect(page.locator('.portal-told')).toBeFocused()
        expect(await boxes(cards)).toEqual(cardBoxes)
      }
    })
  }
}
