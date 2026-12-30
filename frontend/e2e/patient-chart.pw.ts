import { test, expect } from '@playwright/test'

const patient = {
  id: 5, full_name: 'Daniel Reyes', mrn: 'SYN-00005', sex: 'male', age: 58, date_of_birth: '1968-03-02',
  waiting_count: 0, open_conflict_count: 1, reading_document_count: 0, failed_document_count: 0,
  open_concern_count: 0, summary_status: 'ready',
}
const documents = ['discharge.pdf', 'prescription.pdf'].map((filename, index) => ({
  id: index + 1, filename, document_date: index ? '2026-11-12' : '2026-10-01',
  created_at: '2026-11-12T09:00:00Z', status: 'done', doc_type: 'prescription', mime_type: 'application/pdf',
  fact_count: 1, patient_id: 5, uploaded_by_name: 'Demo Clinician', portal_hidden_at: null,
}))
const facts = documents.map(({ id, filename, document_date }) => {
  const current = { kind: 'medication', name: 'Metformin', dose: 500 * id, dose_unit_text: 'mg', fact_date: document_date }
  return {
    id, patient_id: 5, document_id: id, document_filename: filename, status: 'approved', current, drug_class: null, normalized_name: null, correction: null,
    extracted: { ...current, page: 1, quote: 'Metformin ' + current.dose + ' mg' }, problems: [],
    review: { reviewer_name: 'Demo Clinician', reviewed_at: '2026-11-14T09:00:00Z' },
  }
})
const draft = {
  id: 1, created_at: '2026-11-15T09:00:00Z', requested_by_name: 'Demo Clinician',
  out_of_date: false, approved: false, approval_blockers: ['1 possible conflict is still open. Resolve it first.'], dropped_count: 0,
  sentences: facts.map(f => ({ text: 'Your record lists ' + f.extracted.quote + '.', citations: [
    { fact_id: f.id, document_id: f.id, document_filename: f.document_filename, page: 1 },
  ] })),
}
const responses = new Map<string, unknown>([
  ['auth/me', { id: 1, role: 'clinician', full_name: 'Demo Clinician', email: 'demo@clinic.example' }],
  ['patients', [{ ...patient, latest_document_at: draft.created_at, work_previews: {
    conflicts: { issue: 'The doses differ.', source: 'prescription.pdf' },
  } }]],
  ['patients/5/audit', []], ['patients/5/concerns', []],
  ['patients/5/timeline', documents.map((doc, i) => ({
    document_id: doc.id, filename: doc.filename, doc_type: doc.doc_type, date: doc.document_date,
    dated_by: 'document', waiting_count: 0, facts: [{ id: doc.id, kind: 'medication', corrected: false, values: facts[i].current }],
  }))],
  ['documents/1/pages/1', { page: 1, text: 'Discharge: Metformin 500 mg', source: 'pdf_text' }],
  ['patients/5', patient], ['patients/5/facts', facts], ['patients/5/documents', documents],
  ['patients/5/conflicts', { unnormalized_count: 0, conflicts: [
    { id: 1, patient_id: 5, rule: 'C1', status: 'open', decision: null, history: [], facts,
      reasons: ['The doses differ.'], created_at: draft.created_at },
  ] }],
  ['documents/2/pages/1', { page: 1, text: 'Prescription: Metformin 1000 mg', source: 'pdf_text' }],
  ['patients/5/summary', { current: draft, attempt: null }],
  ['patients/5/patient-overview', { current: draft, attempt: null }],
])
for (const width of [390, 1280]) {
  test('compares sources and checks paired evidence at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      const key = new URL(route.request().url()).pathname.slice(5)
      return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
    })
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.goto('/patients/5/conflicts')
    const entries = page.getByRole('group', { name: 'Sources', exact: true }).getByRole('button')
    await expect(entries.first()).toContainText('prescription.pdf')
    await expect(entries.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('mark').first()).toContainText('Metformin 1000 mg')
    await fits()
    await page.getByRole('link', { name: 'Summary', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Medications' })).toBeVisible()
    await page.getByRole('button', { name: /Source 1:/ }).click()
    await expect(page.getByRole('group', { name: 'Source 1' })).toBeInViewport()
    await fits()
    await page.getByRole('link', { name: 'Patient overview' }).click()
    await expect(page.getByRole('region', { name: 'Sources, for staff' }).locator('blockquote').first()).toHaveText('Metformin 500 mg')
    await expect(page.getByRole('button', { name: 'Approve for patient' })).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Review conflicts' })).toHaveAttribute('href', '/patients/5/conflicts')
    await fits()
  })
}

for (const role of ['clinician', 'nurse']) {
  test(`Spotlight keeps the ${role}'s Inspector in place through failure and retry`, async ({ page }) => {
    await page.setViewportSize({ width: role === 'nurse' ? 360 : 1280, height: 820 })
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    let searches = 0
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request()
      const key = new URL(request.url()).pathname.slice(5)
      if (key === 'auth/me') return route.fulfill({ json: { id: 2, role, full_name: 'Demo Staff', email: 'staff@example.test' } })
      if (key === 'patients/5/search') {
        expect(request.method()).toBe('POST')
        expect(request.postDataJSON()).toEqual({ query: 'Metformin' })
        if (++searches === 1) {
          await pending
          return route.fulfill({ status: 503, json: { detail: 'Search unavailable.' } })
        }
        return route.fulfill({ json: [{ document_id: 2, filename: documents[1].filename, page: 1, text: facts[1].extracted.quote }] })
      }
      return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
    })
    await page.goto('/patients/5/facts?fact=1')
    const inspector = page.getByRole('region', { name: 'Fact inspector' })
    await expect(inspector.getByRole('heading')).toHaveText('Metformin 500 mg')
    const trigger = page.getByRole('button', { name: 'Search documents' })
    await trigger.focus()
    const top = await page.evaluate(() => window.scrollY)
    await trigger.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Search documents' })
    const field = dialog.getByRole('searchbox')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('')
    if (role === 'nurse') {
      // The chart is taller than this viewport. A wheel over the backdrop must not move it.
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(820)
      await page.mouse.move(20, 45)
      await page.mouse.wheel(0, 500)
    }
    await expect(dialog.getByRole('button', { name: 'Search', exact: true })).toBeDisabled()
    await field.pressSequentially('Metformin')
    await field.press('Enter')
    await expect(dialog.getByRole('status')).toHaveText('Searching…')
    release()
    await expect(dialog.getByRole('alert')).toHaveText('Search unavailable.')
    await dialog.getByRole('button', { name: 'Try again' }).click()
    const link = dialog.getByRole('link', { name: 'Open prescription.pdf, page 1' })
    await expect(link).toHaveAttribute('href', '/api/documents/2/file#page=1')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(dialog.locator('mark')).toHaveText('Metformin')
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await field.press('Escape')
    await expect(trigger).toBeFocused()
    await expect(inspector.getByRole('heading')).toHaveText('Metformin 500 mg')
    expect(await page.evaluate(() => window.scrollY)).toBe(top)
  })
}

for (const [width, language] of [[1440, 'en'], [1170, 'es'], [390, 'en'], [320, 'en'], [320, 'es']] as const) {
  test(`staff views keep the same gutters and controls at ${width}px in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.addInitScript(lang => localStorage.setItem('careloop.language', lang), language)
    await page.route(url => url.pathname.startsWith('/api/'), route => {
      const key = new URL(route.request().url()).pathname.slice(5)
      return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
    })
    const positions = (selector: string) => page.locator(selector).evaluateAll(async nodes => {
      await document.fonts.ready
      return nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect()
        return [x, y, width, height]
      })
    })
    await page.goto('/patients')
    await expect(page.getByRole('rowheader')).toContainText(patient.full_name)
    await page.locator('.save-patient').click()
    const header = '.rounds-hero h1, .rounds-hero input, .rounds-hero .button, .rounds-sheet'
    const [title, search, add, sheet] = await positions(header)
    for (const view of ['all', 'saved']) {
      const link = page.locator(`.app-rail a[href="/patients?view=${view}"]`)
      await link.click()
      await expect(link).toHaveAttribute('aria-current', 'page')
      const [nextTitle, nextSearch, nextAdd, nextSheet] = await positions(header)
      expect(nextTitle.slice(0, 2)).toEqual(title.slice(0, 2))
      expect(nextSearch).toEqual(search)
      expect(nextAdd).toEqual(add)
      expect(nextSheet.slice(0, 3)).toEqual(sheet.slice(0, 3))
    }

    // Empty Saved hides the search. The heading and Add patient stay where they were.
    await page.locator('.save-patient').click()
    await expect(page.locator('.rounds-hero input')).toHaveCount(0)
    const [emptyTitle, emptyAdd] = await positions(header)
    expect(emptyTitle.slice(0, 2)).toEqual(title.slice(0, 2))
    expect(emptyAdd).toEqual(add)
    await page.goto('/patients/5/conflicts')
    await expect(page.locator('.allergy-band--caution')).toBeVisible()
    const chart = '.patient-header, .tab-nav__tab'
    const baseline = await positions(chart)
    expect(baseline[0][0]).toBeCloseTo(sheet[0], 0)
    expect(baseline[0][2]).toBeCloseTo(sheet[2], 0)
    for (const path of ['documents', 'facts', 'timeline', 'summary', 'patient-overview', 'conflicts']) {
      const tab = page.locator(`.tab-nav__tab[href="/patients/5/${path}"]`)
      await tab.click()
      await expect(tab).toHaveAttribute('aria-current', 'page')
      expect(await positions(chart)).toEqual(baseline)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  })
}

// Nothing on the chart moves unless the user acts on it, and then only what they acted on.
for (const width of [900, 1060, 1280, 1440]) {
  test(`the chart holds still through loading, refusals and closed panels at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const waiting = { ...facts[0], id: 3, status: 'pending', review: null, extracted: { ...facts[0].extracted, page: 2 } }
    let releaseFacts!: () => void
    let releaseText!: () => void
    const factsHeld = new Promise<void>(resolve => { releaseFacts = resolve })
    const textHeld = new Promise<void>(resolve => { releaseText = resolve })
    let releasePatient!: () => void
    const patientHeld = new Promise<void>(resolve => { releasePatient = resolve })
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const key = new URL(route.request().url()).pathname.slice(5)
      if (route.request().method() !== 'GET') return route.fulfill({ status: 503, json: { detail: 'Refused for this test.' } })
      if (key === 'patients/5') await patientHeld
      if (key === 'patients/5/facts') await factsHeld
      if (/^documents\/\d+\/pages/.test(key)) await textHeld
      if (key === 'patients/5/facts') return route.fulfill({ json: [...facts, waiting] })
      if (key === 'patients/5/patient-overview') {
        return route.fulfill({ json: { current: { ...draft, approval_blockers: [] }, attempt: null } })
      }
      return responses.has(key) ? route.fulfill({ json: responses.get(key) }) : route.fulfill({ status: 404 })
    })
    const at = (selector: string) => page.locator(selector).evaluateAll(async nodes => {
      await document.fonts.ready
      return nodes.map(node => {
        const { x, y } = node.getBoundingClientRect()
        return [Math.round(x + scrollX), Math.round(y + scrollY)]
      })
    })
    const tabs = '.tab-nav__tab'

    // Loading: the patient, then the allergies, then the page text.
    await page.goto('/patients/5/documents?document=1')
    await expect(page.locator(tabs)).toHaveCount(6)
    const loadingTabs = await at(tabs)
    releasePatient()
    await expect(page.getByRole('heading', { level: 1, name: patient.full_name })).toBeVisible()
    expect(await at(tabs)).toEqual(loadingTabs)
    const links = page.locator('.reader-body footer')
    await expect(links).toBeVisible()
    const footer = await at('.reader-body footer')
    releaseFacts()
    await expect(page.locator('.allergy-band--caution')).toBeVisible()
    releaseText()
    await expect(page.locator('.reader-source')).toBeVisible()
    expect(await at(tabs)).toEqual(loadingTabs)
    await expect(page.getByRole('combobox', { name: 'Preview page' })).toBeVisible()
    expect(await at('.reader-body footer')).toEqual(footer)

    // Closing the source leaves the ledger where it was.
    await page.locator('.tab-nav__tab[href$="/conflicts"]').click()
    await expect(page.locator('.ledger-dock mark').first()).toBeVisible()
    const ledger = await at('.ledger__entry')
    await page.getByRole('button', { name: 'Close source' }).click()
    await expect(page.locator('.ledger-dock mark')).toHaveCount(0)
    // Beside the ledger the dock's place is held; stacked under it, nothing needs it.
    if (width >= 1280) await expect(page.getByText('Select a source to read it here.')).toBeVisible()
    expect(await at('.ledger__entry')).toEqual(ledger)

    // A refused approval appears under the buttons, on Facts and on Patient overview.
    await page.locator('.tab-nav__tab[href$="/facts"]').click()
    const approveFact = page.locator('.review-bar__actions .button--primary')
    await expect(approveFact).toBeVisible()
    const decisions = await at('.review-bar__actions .button, .fact-card__select')
    await approveFact.click()
    await expect(page.locator('.review-bar__refused')).toBeVisible()
    expect(await at('.review-bar__actions .button, .fact-card__select')).toEqual(decisions)

    await page.locator('.tab-nav__tab[href$="/patient-overview"]').click()
    const approve = page.getByRole('button', { name: 'Approve for patient' })
    await expect(approve).toBeVisible()
    const overview = await at('.overview-doc header, .overview-doc__sentences li')
    await approve.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Refused for this test.' })).toBeInViewport()
    expect(await at('.overview-doc header, .overview-doc__sentences li')).toEqual(overview)
  })
}
