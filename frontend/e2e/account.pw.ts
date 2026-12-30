import { expect, test } from '@playwright/test'

const user = {
  id: 1, full_name: 'Aleksandra Wiśniewska-Kowalczyk',
  email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
}

for (const role of ['patient', 'clinician', 'nurse', 'admin']) {
  test(`${role} can operate the rail and account menu at both breakpoints`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.route('**/api/auth/me', route => route.fulfill({ json: { ...user, role } }))
    await page.goto('/account')
    const toggle = page.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ })
    const trigger = page.getByRole('button', { name: /Aleksandra/ })
    const menu = page.getByRole('dialog')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const brand = page.getByRole('link', { name: 'CareLoop' })
    const positions = () => page.locator('header .app-brand__mark, header .app-rail__toggle > svg, header nav a svg, header .account__avatar')
      .evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect()
        return [x + width / 2, y + height / 2]
      }))
    const before = await positions()
    for (const [x] of before) expect(Math.abs(x - 38.5)).toBeLessThan(1)
    const rail = page.getByRole('banner')
    const link = rail.locator('nav a:not([aria-current])').first()
    const caption = rail.locator('.app-rail__area')
    const labels = [caption, link.locator('.app-rail__label'), toggle.locator('.app-rail__label'), trigger.locator('small')]
    for (const element of labels) {
      await expect(element).toHaveCSS('font-family', /IBM Plex Sans/)
      await expect(element).toHaveCSS('font-size', '14px')
      await expect(element).toHaveCSS('color', 'rgb(0, 0, 0)')
    }
    for (const icon of [toggle.locator('svg'), link.locator('svg')]) {
      await expect(icon).toHaveCSS('color', 'rgb(0, 0, 0)')
    }
    await link.hover()
    await expect(link).toHaveCSS('color', 'rgb(0, 0, 0)')
    await expect(rail).toHaveCSS('width', '248px')
    await expect(rail.getByRole('navigation').getByRole('link').first()).toHaveCSS('font-size', '14px')
    if (role === 'admin' || role === 'patient') {
      const handle = rail.getByRole('separator', { name: 'Resize sidebar' })
      for (const [key, width] of [['End', '360px'], ['Home', '180px']]) {
        await handle.press(key)
        await expect(rail).toHaveCSS('width', width)
        expect(await positions()).toEqual(before)
      }
    }
    const restoredWidth = role === 'admin' || role === 'patient' ? '180px' : '248px'
    const expanded = await toggle.boundingBox()
    const account = await trigger.boundingBox()
    expect(expanded!.y + expanded!.height).toBeLessThanOrEqual(account!.y)
    expect(account!.y - expanded!.y - expanded!.height).toBeLessThanOrEqual(12)
    await expect(caption).toHaveCSS('text-transform', 'none')
    const links = rail.getByRole('navigation').getByRole('link')
    await brand.press('Tab')
    await expect(links.first()).toBeFocused()
    await links.last().press('Tab')
    await expect(toggle).toBeFocused()
    // The shell places every page. It slides as one piece: same size, height and wrapping.
    const layout = () => page.locator('main, main *').evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }))
    const still = await layout()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(rail).toHaveCSS('width', '78px')
    expect(await positions()).toEqual(before)
    const slid = await layout()
    const shift = slid[0][0] - still[0][0]
    expect(shift).toBeLessThan(0)
    expect(slid.map(([x, ...rest]) => [Math.round(x - shift), ...rest])).toEqual(still.map(([x, ...rest]) => [Math.round(x), ...rest]))
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(rail).toHaveCSS('width', restoredWidth)
    expect(await positions()).toEqual(before)
    await toggle.click()
    const first = page.getByRole('navigation').getByRole('link').first()
    await toggle.press('Tab')
    await expect(trigger).toBeFocused()
    await brand.press('Tab')
    await expect(first).toBeFocused()
    await expect(first.locator('.tip')).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    await trigger.click()
    await expect(menu.getByRole('button', { name: 'Close' })).toBeFocused()
    await expect(menu.getByText(user.email)).toBeInViewport()
    await menu.getByRole('radio', { name: 'Light' }).press('ArrowRight')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(toggle).toHaveCSS('color', 'rgb(176, 184, 196)')
    await expect(caption).toHaveCSS('color', 'rgb(176, 184, 196)')
    await expect(link).toHaveCSS('color', 'rgb(176, 184, 196)')
    // The shared select rule: an open list sits beside its control, never over it.
    const language = menu.getByRole('combobox')
    const control = (await language.boundingBox())!
    await language.click()
    const options = await language.locator('option').evaluateAll(nodes => nodes.map(node => {
      const { top, bottom, height } = node.getBoundingClientRect()
      return { top, bottom, height }
    }))
    expect(options.every(({ top, bottom, height }) =>
      height > 0 && (top >= control.y + control.height || bottom <= control.y))).toBe(true)
    expect(await language.boundingBox()).toEqual(control)
    await language.press('Escape')
    await expect(menu).toBeVisible()
    await language.selectOption('es')
    await expect(menu.getByRole('link', { name: 'Mi cuenta' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    if (role === 'patient') {
      await page.getByRole('button', { name: /barra lateral/i }).click()
      const area = rail.getByText('Portal del paciente')
      await expect(area).toBeVisible()
      expect(await area.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
      expect(await positions()).toEqual(before)
    }
    for (const size of [{ width: 320, height: 680 }, { width: 900, height: 360 }]) {
      await page.setViewportSize(size)
      await expect(page.getByRole('button', { name: /barra lateral/i })).toBeHidden()
      await trigger.click()
      const logout = menu.getByRole('button', { name: 'Cerrar sesión' })
      await logout.scrollIntoViewIfNeeded()
      await expect(logout).toBeInViewport()
      expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.mouse.click(1, 1)
      await expect(trigger).toBeFocused()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
    }
  })
}

test('password validation, saving, retry and confirmation keep focus and values', async ({ page }, info) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ...user, role: 'patient' } }))
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let attempts = 0
  await page.route('**/api/auth/password', async route => {
    if (++attempts === 1) {
      await pending
      await route.fulfill({ status: 503 })
    } else await route.fulfill({ status: 204 })
  })
  await page.goto('/account')
  const submit = page.getByRole('button', { name: 'Change password' })
  const current = page.locator('input[name=current]')
  await submit.click()
  await expect(current).toBeFocused()
  await current.fill('synthetic-current')
  await page.locator('input[name=next]').fill('synthetic-replacement')
  await page.locator('input[name=again]').fill('synthetic-replacement')
  await submit.click()
  await expect(page.getByRole('button', { name: 'Changing…' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('saving.png') })
  release()
  await expect(submit).toBeEnabled()
  await expect(current).toHaveValue('synthetic-current')
  await submit.click()
  await expect(page.getByRole('status')).toHaveText('Your password is changed.')
  await expect(current).toHaveValue('')
  expect(attempts).toBe(2)
})
