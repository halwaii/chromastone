import { expect, test } from '@playwright/test'

const title = 'Chromastone · Webhook Inspector and Developer Tools'
const favicon = '/assets/chromastone-icon.svg'
const preview = '/assets/chromastone-social.png'
const productionOrigin = 'https://chromastone-production.up.railway.app'

test('serves public metadata and assets without running JavaScript', async ({ request }) => {
  const home = await request.get('/')
  expect(home.ok()).toBe(true)
  const html = await home.text()
  expect(html).toContain(`<title>${title}</title>`)
  for (const tool of ['JSON Studio', 'JWT Debugger', 'Encoding Toolkit', 'Regex Playground', 'Cron Builder']) {
    expect(html).toContain(tool)
  }
  expect(html).toContain(`href="${favicon}"`)
  expect(html).toContain(`property="og:title" content="${title}"`)
  expect(html).toContain(`rel="canonical" href="${productionOrigin}/"`)
  expect(html).toContain(`property="og:url" content="${productionOrigin}/"`)
  expect(html).toContain(`property="og:image" content="${productionOrigin}${preview}"`)
  expect(html).toContain('name="twitter:card" content="summary_large_image"')
  expect(html).toContain(`name="twitter:image" content="${productionOrigin}${preview}"`)

  const privacy = await request.get('/privacy')
  expect(privacy.ok()).toBe(true)
  const privacyHTML = await privacy.text()
  expect(privacyHTML).toContain('<title>Privacy and Retention · Chromastone</title>')
  expect(privacyHTML).toContain(`rel="canonical" href="${productionOrigin}/privacy"`)
  expect(privacyHTML).toContain(`property="og:url" content="${productionOrigin}/privacy"`)
  expect(privacyHTML).toContain('webhook captures, retention, and management tokens')
  expect(privacyHTML).toContain('name="twitter:card" content="summary"')
  expect(privacyHTML).toContain(`href="${favicon}"`)

  const icon = await request.get(favicon)
  expect(icon.ok()).toBe(true)
  expect(icon.headers()['content-type']).toMatch(/^image\/svg\+xml/)
  expect(await icon.text()).toContain('Chromastone cat')
  const image = await request.get(preview)
  expect(image.ok()).toBe(true)
  expect(image.headers()['content-type']).toMatch(/^image\/png/)
  const binary = await image.body()
  expect(binary.toString('ascii', 12, 16)).toBe('IHDR')
  expect([binary.readUInt32BE(16), binary.readUInt32BE(20)]).toEqual([1200, 630])
  const robots = await request.get('/robots.txt')
  expect(robots.headers()['content-type']).toMatch(/^text\/plain/)
  expect((await robots.text()).trim().split(/\r?\n/)).toEqual([
    'User-agent: *', 'Allow: /', 'Allow: /privacy', 'Disallow: /api/', 'Disallow: /webhooks/',
  ])
})

test('preserves mobile keyboard navigation and titles for all six tools', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await expect(page).toHaveTitle(title)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  await page.getByRole('link', { name: 'Open Workspace' }).first().click()
  const nav = page.getByRole('navigation', { name: 'Workspace tools' })
  for (const tool of ['Webhook Inspector', 'JSON Studio', 'JWT Debugger', 'Encoding Toolkit', 'Regex Playground', 'Cron Builder']) {
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click()
    await nav.getByRole('link', { name: tool, exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveTitle(`${tool} · Chromastone`)
    await expect(page.getByRole('heading', { name: tool, level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.goto('/privacy')
  await expect(page).toHaveTitle('Privacy and Retention · Chromastone')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
})
