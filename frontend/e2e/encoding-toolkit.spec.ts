import { expect, test } from '@playwright/test'

const path = '/#/workspace/encoding-toolkit'

test('converts, swaps and copies Unicode text without sending or saving it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.locator('.tool-grid').getByRole('link', { name: /Encoding Toolkit/ }).click()
  await expect(page.getByRole('heading', { name: 'Encoding Toolkit', level: 1 })).toBeVisible()
  const input = page.getByRole('textbox', { name: 'Input', exact: true })
  const output = page.getByRole('textbox', { name: 'Output', exact: true })
  const text = 'encoding-privacy-marker 雪 🚀 <img src="/unexpected">'
  const encoded = Buffer.from(text).toString('base64url')
  const unexpectedRequests: string[] = []
  const origin = new URL(page.url()).origin
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin !== origin || url.pathname.startsWith('/api/') || url.pathname === '/health'
      || url.pathname === '/unexpected' || request.method() !== 'GET'
      || url.href.includes('encoding-privacy-marker') || url.href.includes(encoded)) {
      unexpectedRequests.push(request.url())
    }
  })
  await page.getByRole('button', { name: 'Load example' }).click()
  await expect(input).toHaveValue('Chromastone 🚀')
  await page.getByLabel('Format or algorithm').selectOption('base64url')
  await input.fill(text)
  const encode = page.getByRole('button', { name: 'Encode', exact: true })
  await encode.focus()
  await page.keyboard.press('Enter')
  await expect(output).toHaveValue(encoded)
  await expect(page.getByText(`${Buffer.byteLength(text)} B · 256 KiB limit`)).toBeVisible()
  await page.getByRole('button', { name: 'Copy output' }).click()
  await expect(page.getByText('Output copied.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(encoded)
  await page.getByRole('button', { name: 'Swap' }).click()
  await expect(input).toHaveValue(encoded)
  await expect(output).toHaveValue(text)
  await page.getByRole('button', { name: 'Decode', exact: true }).click()
  await expect(page.getByText('Output ready.')).toBeVisible()
  await expect(output).toHaveValue(text)
  await expect(page.locator('.encoding-toolkit img')).toHaveCount(0)
  expect(await page.evaluate(([original, converted]) => {
    const state = JSON.stringify({ url: location.href, local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie })
    return state.includes(original) || state.includes(converted)
  }, [text, encoded])).toBe(false)
  expect(unexpectedRequests).toEqual([])
  await page.reload()
  await expect(input).toHaveValue('')
  await expect(output).toHaveValue('')
})

test('validates input, hashes with Web Crypto, and fits a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(path)
  const input = page.getByRole('textbox', { name: 'Input', exact: true })
  const output = page.getByRole('textbox', { name: 'Output', exact: true })
  await page.getByLabel('Direction').selectOption('decode')
  await input.fill('Zh==')
  await page.getByRole('button', { name: 'Decode', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Invalid Base64')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('🚀'.repeat(65537))
  await expect(page.getByRole('alert')).toContainText('256 KiB')
  await page.getByLabel('Format or algorithm').selectOption('SHA-384')
  await expect(page.getByRole('button', { name: 'Swap' })).toHaveCount(0)
  await expect(page.getByLabel('Direction')).toHaveCount(0)
  await input.fill('abc')
  await page.getByRole('button', { name: 'Generate hash' }).click()
  await expect(output).toHaveValue('cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7')
  await expect(page.getByText('96 B', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(input).toHaveValue('')
  await expect(output).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
})
