import { expect, test } from '@playwright/test'

test('keeps the crystal prominent, loads local fonts, and lets users pause its motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByRole('img', { name: "Chromastone's faceted violet crystal logo" })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.fonts.check('500 16px "Space Grotesk"'))).toBe(true)
  expect(await page.evaluate(() => document.fonts.check('400 16px "DM Sans"'))).toBe(true)
  for (const font of ['space-grotesk-latin', 'dm-sans-latin']) {
    const response = await page.request.get(`/assets/fonts/${font}.woff2`)
    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain('font/woff2')
    expect((await response.body()).toString('ascii', 0, 4)).toBe('wOF2')
  }
  const orbit = page.locator('.crystal-orbit').first()
  await expect(orbit).toHaveCSS('animation-name', 'electron-orbit')
  const rotation = page.locator('.crystal-turn')
  const crystal = page.locator('.crystal-float')
  await expect(crystal).toHaveCSS('animation-name', 'crystal-drift')
  await page.getByRole('button', { name: 'Pause crystal animation' }).click()
  await expect(orbit).toHaveCSS('animation-play-state', 'paused')
  await expect(rotation).toHaveCSS('animation-play-state', 'paused')
  await expect(crystal).toHaveCSS('animation-play-state', 'paused')
  await page.getByRole('button', { name: 'Play crystal animation' }).click()
  await expect(crystal).toHaveCSS('animation-play-state', 'running')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(orbit).toHaveCSS('animation-name', 'none')
  await expect(rotation).toHaveCSS('animation-name', 'none')
  await expect(crystal).toHaveCSS('animation-name', 'none')
  await expect(page.getByRole('button', { name: /crystal animation/ })).toBeHidden()
  await expect(page.getByText('Motion reduced', { exact: true })).toBeVisible()
})

test('keeps the header logo and navigation visible on phones and anchors below the header', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const header = page.getByRole('banner')
    await expect(header.getByRole('link', { name: 'Chromastone home' })).toBeVisible()
    const navigation = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(navigation.getByRole('link', { name: 'Explore tools' })).toBeVisible()
    await expect(navigation.getByRole('link', { name: 'How it works' })).toBeVisible()
    await navigation.getByRole('link', { name: 'Explore tools' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#tools$/)
    const headerBox = await header.boundingBox()
    const toolsBox = await page.locator('#tools').boundingBox()
    expect(toolsBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('opens both featured tools from the crystal', async ({ page }) => {
  for (const name of ['Webhook Inspector', 'JSON Studio']) {
    await page.goto('/')
    await page.getByRole('navigation', { name: 'Featured tools' }).getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  }
})

test('explores sample requests with the keyboard without sending a webhook', async ({ page }) => {
  const mutations: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/webhooks/')) {
      mutations.push(request.url())
    }
  })
  await page.goto('/')
  const preview = page.getByRole('region', { name: 'Interactive webhook example' })
  const issue = preview.getByRole('button', { name: /issue.opened/ })
  await issue.focus()
  await page.keyboard.press('Enter')
  await expect(issue).toHaveAttribute('aria-pressed', 'true')
  await expect(preview.getByLabel('Sample request body')).toContainText('Ship something good')
  await expect(preview.getByRole('button', { name: /deployment.ready/ })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(preview.getByRole('button', { name: /health.check/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(preview.getByLabel('Sample request body')).toContainText('"service"')
  expect(mutations).toEqual([])
})

test('finds tools by name and description and recovers from empty results', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Find a developer tool' })
  const tools = page.locator('.tool-grid')
  await search.fill('  jSoN  ')
  await expect(tools.getByRole('link')).toHaveCount(1)
  await expect(tools.getByRole('heading', { name: 'JSON Studio' })).toBeVisible()
  await search.fill('SHA')
  await expect(tools.getByRole('link')).toHaveCount(1)
  await expect(tools.getByRole('heading', { name: 'Encoding Toolkit' })).toBeVisible()
  await search.fill('no-such-tool')
  await expect(tools.getByRole('link')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('No tools found')
  await search.fill('')
  await expect(tools.getByRole('link')).toHaveCount(8)
  await tools.getByRole('link', { name: /JSON Studio/ }).click()
  await expect(page.getByRole('heading', { name: 'JSON Studio', level: 1 })).toBeVisible()
})

test('keeps landing and privacy readable at narrow widths and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('.inspector-preview').evaluate((node) => getComputedStyle(node).animationName)).toBe(
      'none',
    )
    await page.getByRole('button', { name: /issue.opened/ }).click()
    await expect(page.getByLabel('Sample request body')).toContainText('Ship something good')
    await page.goto('/privacy')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
