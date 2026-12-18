import { expect, test } from '@playwright/test'

test('keeps the desktop sidebar and header visible while the workspace scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 650 })
  await page.goto('/#/workspace/json-studio')
  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' })
  const main = page.getByRole('main')
  const editor = page.getByLabel('Input', { exact: true })
  await editor.fill('{"keep":"this"}')
  const sidebarBounds = (await sidebar.boundingBox())!
  const openBounds = (await main.boundingBox())!
  expect(sidebarBounds).toMatchObject({ x: 0, y: 0, height: 650 })
  expect(openBounds.x).toBe(sidebarBounds.width)
  await main.evaluate((element) => { element.scrollTop = element.scrollHeight })
  expect(await main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await sidebar.boundingBox()).toEqual(sidebarBounds)

  const close = sidebar.getByRole('button', { name: 'Close sidebar' })
  await close.focus()
  await page.keyboard.press('Enter')
  const opener = page.getByRole('button', { name: 'Open sidebar' })
  await expect(sidebar).toBeHidden()
  await expect(opener).toBeFocused()
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => main.boundingBox()).toMatchObject({ x: 0, width: 1440 })
  expect((await opener.boundingBox())!.y).toBeLessThan(openBounds.y)
  await expect(editor).toHaveValue('{"keep":"this"}')

  await page.keyboard.press('Space')
  await expect(close).toBeFocused()
  await expect(close).toHaveAttribute('aria-expanded', 'true')
  await expect(editor).toHaveValue('{"keep":"this"}')
})

test('slides the desktop sidebar and resizes the workspace together', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/workspace/json-studio')
  const sidebar = page.locator('#workspace-sidebar')
  for (const action of ['Close sidebar', 'Open sidebar']) {
    const frames = await page.getByRole('button', { name: action }).evaluate(async (button) => {
      const workspace = document.querySelector('.workspace')!
      const sidebar = document.querySelector('#workspace-sidebar')!
      const pane = document.querySelector('.workspace-pane')!
      const frames = []
      const trigger = button as HTMLButtonElement
      trigger.click()
      const start = performance.now()
      while (performance.now() - start < 350) {
        await new Promise(requestAnimationFrame)
        frames.push({
          sidebarRight: sidebar.getBoundingClientRect().right,
          paneLeft: pane.getBoundingClientRect().left,
          paneRight: pane.getBoundingClientRect().right,
          overflow: workspace.scrollWidth > workspace.clientWidth,
        })
      }
      return frames
    })
    const intermediate = frames.filter(({ paneLeft }) => paneLeft > 0 && paneLeft < 264)
    expect(intermediate.length, `${action}: ${JSON.stringify(frames)}`).toBeGreaterThan(0)
    for (const frame of frames) {
      expect(Math.abs(frame.sidebarRight - frame.paneLeft)).toBeLessThan(1)
      expect(frame.paneRight).toBeCloseTo(1440, 0)
      expect(frame.overflow).toBe(false)
    }
    expect(frames.at(-1)?.paneLeft).toBe(action === 'Close sidebar' ? 0 : 264)
    await expect(sidebar).toHaveJSProperty('inert', action === 'Close sidebar')
  }
})

test('slides the mobile drawer in both directions and respects reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/workspace/json-studio')
  const drawer = page.locator('#workspace-drawer')
  for (const action of ['Open sidebar', 'Close sidebar']) {
    const frames = await page.getByRole('button', { name: action }).evaluate(async (button) => {
      const drawer = document.querySelector<HTMLDialogElement>('#workspace-drawer')!
      const frames = []
      const trigger = button as HTMLButtonElement
      trigger.click()
      const start = performance.now()
      while (performance.now() - start < 350) {
        await new Promise(requestAnimationFrame)
        frames.push({
          left: drawer.getBoundingClientRect().left,
          display: getComputedStyle(drawer).display,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        })
      }
      return frames
    })
    expect(frames.some(({ left, display }) => left < 0 && left > -280 && display !== 'none')).toBe(true)
    expect(frames.every(({ overflow }) => !overflow)).toBe(true)
    await expect(drawer).toHaveJSProperty('open', action === 'Open sidebar')
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  await expect(drawer).toHaveCSS('transition-duration', '0s')
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('.workspace')).toHaveCSS('transition-duration', '0s')
})

test('keeps tool history and desktop sidebar state across hash navigation', async ({ page }) => {
  await page.goto('/#/workspace/json-studio')
  const navigation = page.getByRole('navigation', { name: 'Workspace tools' })
  const studio = navigation.getByRole('link', { name: 'JSON Studio', exact: true })
  const jwt = navigation.getByRole('link', { name: 'JWT Debugger', exact: true })
  await expect(navigation.getByRole('link')).toHaveCount(8)
  await expect(studio).toHaveAttribute('aria-current', 'page')
  await studio.focus()
  await page.keyboard.press('Tab')
  await expect(jwt).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/workspace\/jwt-debugger$/)
  await expect(jwt).toHaveAttribute('aria-current', 'page')

  await page.getByRole('button', { name: 'Close sidebar' }).click()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'JSON Studio', level: 1 })).toBeVisible()
  await expect(navigation).toBeHidden()
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'JWT Debugger', level: 1 })).toBeVisible()
  await expect(navigation).toBeHidden()
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  await expect(jwt).toHaveAttribute('aria-current', 'page')
})

test('scrolls the tool list independently on a short desktop viewport', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 340 })
  await page.goto('/#/workspace/json-studio')
  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' })
  const navigation = sidebar.getByRole('navigation')
  const close = sidebar.getByRole('button', { name: 'Close sidebar' })
  const buttonBounds = await close.boundingBox()
  await navigation.getByRole('link', { name: 'SQL Playground' }).focus()
  expect(await navigation.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await close.boundingBox()).toEqual(buttonBounds)
})

test('dismisses the mobile drawer on Escape, backdrop click, and keyboard selection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/#/workspace/json-studio')
  const opener = page.getByRole('button', { name: 'Open sidebar' })
  const drawer = page.getByRole('dialog', { name: 'Workspace sidebar' })
  const close = drawer.getByRole('button', { name: 'Close sidebar' })
  const editor = page.getByLabel('Input', { exact: true })
  await editor.fill('{"keep":"this"}')

  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(close).toBeFocused()
  await expect(drawer.getByRole('link')).toHaveCount(9)
  await expect(drawer.getByRole('link', { name: 'JSON Studio' })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(opener).toBeFocused()
  await expect(editor).toHaveValue('{"keep":"this"}')

  await opener.click()
  await expect(drawer).toBeVisible()
  await page.mouse.click(315, 200)
  await expect(drawer).toBeHidden()
  await expect(opener).toBeFocused()

  await page.keyboard.press('Space')
  await expect(close).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(drawer.getByRole('link', { name: 'Webhook Inspector' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/workspace\/webhook-inspector$/)
  await expect(page.getByRole('heading', { name: 'Webhook Inspector', level: 1 })).toBeVisible()
  await expect(drawer).toBeHidden()
  await expect(opener).toBeFocused()
})

test('closes the mobile drawer when selecting the current tool from the workspace root', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/workspace/')
  const opener = page.getByRole('button', { name: 'Open sidebar' })
  await opener.click()
  const drawer = page.getByRole('dialog', { name: 'Workspace sidebar' })
  await drawer.getByRole('link', { name: 'Webhook Inspector' }).click()
  await expect(page).toHaveURL(/#\/workspace\/webhook-inspector$/)
  await expect(drawer).toBeHidden()
  await expect(opener).toBeFocused()
})
