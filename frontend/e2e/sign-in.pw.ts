import { expect, test } from '@playwright/test'

for (const label of ['Email', 'Password']) {
  test(`${label} shows only the rounded outer focus ring`, async ({ page }, info) => {
    await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: { detail: 'Signed out' } }))
    await page.goto('/sign-in')
    const input = page.getByLabel(label, { exact: true })
    const control = page.locator('.sign-in__control').filter({ has: input })
    const idleShadow = await control.evaluate(element => getComputedStyle(element).boxShadow)

    await expect(page.locator('.skip-link')).toHaveCSS('box-shadow', 'none')
    await page.getByRole('link', { name: 'Skip to main content' }).focus()
    await page.keyboard.press('Tab')
    if (label === 'Password') await page.keyboard.press('Tab')
    await expect(input).toBeFocused()
    await expect(control).not.toHaveCSS('box-shadow', idleShadow)
    await expect(control).not.toHaveCSS('box-shadow', 'none')
    await page.locator('.field').filter({ has: input }).screenshot({
      path: info.outputPath('focused.png'),
      animations: 'disabled',
    })
    await expect(input).toHaveCSS('outline-style', 'none')
    await expect(input).toHaveCSS('box-shadow', 'none', { timeout: 1000 })

    // Forced colors suppress shadows, so the rounded control needs a visible outline.
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(control).toHaveCSS('outline-style', 'solid')
    await expect(control).not.toHaveCSS('outline-width', '0px')
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`autofilled email looks like typed email (${colorScheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme })
    await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: { detail: 'Signed out' } }))
    await page.goto('/sign-in')
    const email = page.getByLabel('Email', { exact: true })
    const password = page.getByLabel('Password', { exact: true })
    const field = page.locator('.sign-in__control').filter({ has: email })
    const address = 'demo@clinic.example'
    await email.fill(address)
    await password.focus()
    // Compare only the blank area inside the input, away from text and borders.
    const box = await email.boundingBox()
    if (!box) throw new Error('Email input is not visible')
    const clip = { x: box.x + box.width - 16, y: box.y + 8, width: 8, height: 24 }
    const typed = await page.screenshot({ clip })
    await email.clear()

    // fill() alone never activates Chromium's built-in :autofill styling.
    const cdp = await page.context().newCDPSession(page)
    const { root } = await cdp.send('DOM.getDocument')
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=email]' })
    const { node } = await cdp.send('DOM.describeNode', { nodeId })
    await cdp.send('Autofill.trigger', {
      fieldId: node.backendNodeId,
      address: { fields: [{ name: 'EMAIL_ADDRESS', value: address }] },
    })
    await password.focus()
    await expect(email).toHaveValue(address)
    await expect(page.locator('input[type=email]:autofill')).toHaveCount(1)
    await field.screenshot({ path: info.outputPath('email.png'), animations: 'disabled' })
    const autofilled = await page.screenshot({ clip })
    expect(autofilled.equals(typed), 'Autofill changed the email background').toBe(true)
  })
}
