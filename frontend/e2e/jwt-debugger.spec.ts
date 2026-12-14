import { expect, test } from '@playwright/test'

const path = '/#/workspace/jwt-debugger'
const demoKey = 'chromastone-demo-key-for-hs256-only'

test('decodes dummy JWTs, copies their JSON, and verifies without sending or saving credentials', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.locator('.tool-grid').getByRole('link', { name: /JWT Debugger/ }).click()
  await expect(page.getByRole('heading', { name: 'JWT Debugger', level: 1 })).toBeVisible()
  const requests: string[] = []
  const favicon = new URL('/assets/chromastone-icon.svg', page.url()).href
  page.on('request', (request) => {
    if (request.method() !== 'GET' || request.url() !== favicon) requests.push(request.url())
  })
  await page.getByRole('button', { name: 'Load example' }).click()
  await expect(page.getByText('Signature unchecked.')).toBeVisible()
  const jwt = await page.getByLabel('Compact JWT').inputValue()
  const payload = page.getByLabel('Decoded payload')
  await expect(payload).toHaveValue(/9007199254740993/)
  await expect(payload).toHaveValue(/雪 🚀/)
  await expect(page.getByText('Unexpired', { exact: true })).toBeVisible()
  await expect(page.locator('#jwt-header').locator('..').locator('.json-token-key').first()).toBeVisible()
  await page.getByRole('button', { name: 'Copy header' }).click()
  await expect(page.getByText('Decoded header copied.')).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe(await page.getByLabel('Decoded header').inputValue())
  await page.getByRole('button', { name: 'Copy payload' }).click()
  await expect(page.getByText('Decoded payload copied.')).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe(await payload.inputValue())

  const secret = page.getByLabel('Shared secret (UTF-8)')
  const algorithm = page.getByLabel('Expected algorithm')
  const verify = page.getByRole('button', { name: 'Verify signature' })
  await expect(algorithm).toHaveValue('')
  await expect(secret).toHaveAttribute('type', 'password')
  await secret.fill('test-only-wrong-key')
  await verify.click()
  await expect(page.getByRole('alert')).toHaveText('Select the expected signing algorithm.')
  await algorithm.selectOption('HS384')
  await verify.click()
  await expect(page.getByRole('alert')).toContainText('does not match the expected algorithm')
  await algorithm.selectOption('HS256')
  await verify.click()
  await expect(page.getByRole('alert')).toHaveText('Signature does not match the entered secret.')
  await secret.fill(demoKey)
  await expect(page.getByText('Signature unchecked.')).toBeVisible()
  await verify.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Signature matches the entered secret.')).toBeVisible()
  expect(requests).toEqual([])
  expect(await page.evaluate(([token, key]) => {
    const state = JSON.stringify({ url: location.href, local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie })
    return state.includes(token) || state.includes(key)
  }, [jwt, demoKey])).toBe(false)
  await page.reload()
  await expect(page.getByLabel('Compact JWT')).toHaveValue('')
  await expect(page.getByLabel('Shared secret (UTF-8)')).toHaveCount(0)
})

test('handles expired and malformed tokens, ignores key URLs, and rejects alg:none on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(path)
  const token = page.getByLabel('Compact JWT')
  const decode = page.getByRole('button', { name: 'Decode token' })
  const requests: string[] = []
  const favicon = new URL('/assets/chromastone-icon.svg', page.url()).href
  const accountStatus = new URL('/api/auth/status', page.url()).href
  page.on('request', (request) => {
    if (request.method() !== 'GET' || (request.url() !== favicon && request.url() !== accountStatus)) {
      requests.push(request.url())
    }
  })
  const header = Buffer.from('{"alg":"none","jku":"https://example.invalid/keys","x5u":"https://example.invalid/cert"}').toString('base64url')
  const payload = Buffer.from('{"exp":1,"sub":42,"label":"<img onerror=alert(1)>"}').toString('base64url')
  await token.fill(`${header}.${payload}.`)
  await decode.click()
  await expect(page.getByText('Unsecured token', { exact: true })).toBeVisible()
  await expect(page.getByText('Expired', { exact: true })).toBeVisible()
  await expect(page.getByText('Expected a string.', { exact: true })).toBeVisible()
  await expect(page.locator('.jwt-debugger img')).toHaveCount(0)
  await page.getByLabel('Expected algorithm').selectOption('HS256')
  await page.getByLabel('Shared secret (UTF-8)').fill(demoKey)
  await page.getByRole('button', { name: 'Verify signature' }).click()
  await expect(page.getByRole('alert')).toContainText('alg:none cannot be verified')
  expect(requests).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  await token.fill('bad.token')
  await decode.click()
  await expect(page.getByRole('alert')).toContainText('Expected three compact JWT segments')
  await expect(page.getByLabel('Decoded payload')).toHaveCount(0)
  await token.fill('A'.repeat(32769))
  await expect(page.getByRole('alert')).toContainText('32 KiB')
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(token).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
})
