import { expect, test } from '@playwright/test'

test('shows desktop Dock labels and follows tool links and browser history', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/workspace/json-studio')
  const navigation = page.getByRole('navigation', { name: 'Workspace tools' })
  const studio = navigation.getByRole('link', { name: 'JSON Studio', exact: true })
  const jwt = navigation.getByRole('link', { name: 'JWT Debugger', exact: true })
  await expect(navigation.getByRole('link')).toHaveCount(8)
  await expect(studio).toHaveAttribute('aria-current', 'page')
  await expect(studio.getByText('JSON Studio')).toBeHidden()
  await studio.hover()
  await expect(studio.getByText('JSON Studio')).toBeVisible()

  await studio.focus()
  await page.keyboard.press('Tab')
  await expect(jwt).toBeFocused()
  await expect(jwt.getByText('JWT Debugger')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/workspace\/jwt-debugger$/)
  await expect(jwt).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(studio).toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(jwt).toHaveAttribute('aria-current', 'page')
})

test('keeps the Dock below the scrollable editor across desktop and phone widths', async ({ page }) => {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/#/workspace/json-studio')
    const pane = page.locator('.workspace-pane')
    const dock = page.locator('.workspace-dock')
    const output = page.getByLabel('Output', { exact: true })
    await expect(output).toBeVisible()
    await pane.evaluate((element) => { element.scrollTop = element.scrollHeight })
    const geometry = await page.evaluate(() => {
      const pane = document.querySelector('.workspace-pane')!
      const dock = document.querySelector('.workspace-dock')!
      return {
        paneBottom: pane.getBoundingClientRect().bottom,
        dockTop: dock.getBoundingClientRect().top,
        dockBottom: dock.getBoundingClientRect().bottom,
        paneHasNoHorizontalOverflow: pane.scrollWidth <= pane.clientWidth,
        documentHasNoHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth,
      }
    })
    expect(geometry.paneBottom).toBe(geometry.dockTop)
    expect(geometry.dockBottom).toBe(740)
    expect(geometry.paneHasNoHorizontalOverflow).toBe(true)
    expect(geometry.documentHasNoHorizontalOverflow).toBe(true)
    const outputBounds = (await output.boundingBox())!
    expect(outputBounds.y + outputBounds.height).toBeLessThan(geometry.dockTop)
    await expect(dock.getByRole('button', { name: 'Tools' })).toBeVisible({ visible: width <= 640 })
  }
})

test('opens the mobile sheet by keyboard and restores focus when it closes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/#/workspace/json-studio')
  const editor = page.getByLabel('Input', { exact: true })
  await editor.fill('{"keep":"this"}')
  const trigger = page.getByRole('button', { name: 'Tools', exact: true })
  const sheet = page.getByRole('dialog', { name: 'Tools' })
  const close = sheet.getByRole('button', { name: 'Close tools' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(close).toBeFocused()
  await expect(sheet.getByRole('link')).toHaveCount(8)
  await expect(sheet.getByRole('link', { name: 'JSON Studio' })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Tab')
  await expect(sheet.getByRole('link', { name: 'Webhook Inspector' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(editor).toHaveValue('{"keep":"this"}')

  await page.keyboard.press('Space')
  await expect(close).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/workspace\/webhook-inspector$/)
  await expect(page.getByRole('heading', { name: 'Webhook Inspector', level: 1 })).toBeVisible()
  await expect(sheet).toBeHidden()
  await expect(trigger).toBeFocused()
})


test('closes the mobile sheet when selecting the current tool from the workspace root', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/workspace/')
  const trigger = page.getByRole('button', { name: 'Tools', exact: true })
  await trigger.click()
  const sheet = page.getByRole('dialog', { name: 'Tools' })
  await sheet.getByRole('link', { name: 'Webhook Inspector' }).click()
  await expect(page).toHaveURL(/#\/workspace\/webhook-inspector$/)
  await expect(sheet).toBeHidden()
  await expect(trigger).toBeFocused()
})
