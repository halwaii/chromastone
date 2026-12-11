import { expect, test } from '@playwright/test'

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
