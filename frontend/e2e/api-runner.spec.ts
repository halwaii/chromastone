import { expect, test, type Page } from '@playwright/test'

const path = '/#/workspace/api-runner'
const requestPath = '**/api/runner/execute'

async function openRunner(page: Page) {
  await page.route('**/api/runner/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**' + '/api/auth/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**' + '/api/auth/me', (route) => route.fulfill({ json: { login: 'fixture', avatar: 'https://avatars.githubusercontent.com/u/515?s=64' } }))
  await page.route('**' + '/api/runner/usage', (route) => route.fulfill({ json: { remaining: 49, resetAt: '2099-01-01T00:00:00Z' } }))
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort())
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Request', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Hosted Mode', exact: true }).click()
}

const fixtureResponse = {
  status: 201, status_text: 'Created', duration_ms: 37, body_bytes: 16,
  headers: [{ name: 'X-Test', value: 'upstream fixture' }], body_state: 'text', body: '{"created":true}', truncated: false,
}

test('shows Browser Mode while the hosted endpoint remains disabled', async ({ page }) => {
  await page.goto('/')
  await page.locator('.tool-grid').getByRole('link', { name: /API Runner/ }).click()
  await expect(page.getByRole('button', { name: /Hosted Mode.*Coming Soon/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Browser Mode/ })).toHaveAttribute('aria-pressed', 'true')
  const response = await page.request.post('/api/runner/execute', { data: { method: 'GET', url: 'https://example.com/' } })
  expect(response.status()).toBe(503)
  expect(await response.json()).toMatchObject({ error: { code: 'runner_disabled' } })
})

test('edits request inputs, validates and formats JSON, and inspects the response', async ({ page }) => {
  await openRunner(page)
  await page.route(requestPath, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      method: 'POST', url: 'https://example.com/?tag=two+words',
      headers: [{ name: 'X-Test', value: 'fixture' }, { name: 'Authorization', value: 'Bearer synthetic-token' },
        { name: 'Content-Type', value: 'application/json' }], body: '{\n  "message": "hello"\n}',
    })
    await route.fulfill({ json: fixtureResponse })
  })
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Enter an absolute HTTP or HTTPS URL')
  await page.getByRole('button', { name: 'Load example' }).click()
  await page.getByLabel('Method', { exact: true }).selectOption('POST')
  const add = page.getByRole('button', { name: 'Add parameter' })
  await add.click()
  await page.getByLabel('Parameter name 1').fill('tag')
  await page.getByLabel('Parameter value 1').fill('two words')
  await add.click()
  await page.getByLabel('Parameter name 2').fill('skip')
  await page.getByLabel('Enable parameter 2').uncheck()
  await page.getByRole('button', { name: 'Headers', exact: true }).click()
  await page.getByRole('button', { name: 'Add header' }).click()
  await page.getByLabel('Header name 1').fill('X-Test')
  await page.getByLabel('Header value 1').fill('fixture')
  await page.getByRole('button', { name: 'Add header' }).click()
  await page.getByRole('button', { name: 'Remove header 2' }).click()
  await page.getByRole('button', { name: 'Auth', exact: true }).click()
  await page.getByLabel('Authentication').selectOption('Basic Auth')
  await expect(page.getByLabel('Username')).toBeVisible()
  await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password')
  await page.getByLabel('Authentication').selectOption('API Key')
  await page.getByLabel('Send API key in').selectOption('query')
  await expect(page.getByLabel('API key value')).toHaveAttribute('type', 'password')
  await page.getByLabel('Authentication').selectOption('Bearer Token')
  await page.getByLabel('Bearer token').fill('synthetic-token')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByLabel('Body mode').selectOption('JSON')
  await page.getByLabel('Request body').fill('{')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('invalid JSON')
  await page.getByLabel('Request body').fill('{"message":"hello"}')
  await page.getByRole('button', { name: 'Format JSON' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('201 Created')).toBeVisible()
  await expect(page.getByText('37 ms upstream')).toBeVisible()
  await expect(page.getByText('16 bytes')).toBeVisible()
  await expect(page.getByLabel('Response body')).toHaveValue('{\n  "created": true\n}')
  await page.getByText('Response headers (1)').click()
  await expect(page.getByText('upstream fixture')).toBeVisible()
  await page.getByRole('button', { name: 'Raw text' }).click()
  await expect(page.getByLabel('Response body')).toHaveValue(fixtureResponse.body)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy response' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(fixtureResponse.body)
  await page.getByRole('button', { name: 'Export cURL' }).click()
  await page.getByRole('button', { name: 'Copy redacted command' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("curl --disable --globoff --request POST --url 'https://example.com/'")
  await page.getByRole('button', { name: 'Confirm and copy full command' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Bearer synthetic-token')
})

test('renders upstream errors and HTML as text and keeps only sanitized history across navigation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openRunner(page)
  const markup = '<script>document.body.dataset.executed="yes"</script>'
  await page.route(requestPath, (route) => route.fulfill({ json: {
    ...fixtureResponse, status: 500, status_text: 'Server Error', body: markup, truncated: true,
  } }))
  await page.getByLabel('Request URL').fill('https://example.com/private-path?access=private-query')
  await page.getByRole('button', { name: 'Send', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('500 Server Error')).toBeVisible()
  await expect(page.getByText('Response truncated at the capture limit.')).toBeVisible()
  await expect(page.getByLabel('Response body')).toHaveValue(markup)
  await expect(page.locator('body')).not.toHaveAttribute('data-executed', 'yes')
  const history = page.getByRole('list', { name: 'Recent requests' })
  await expect(history).toContainText('https://example.com')
  await expect(history).not.toContainText(/private|script/)
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const navigation = page.getByRole('navigation', { name: 'Workspace tools' })
  const tools = page.getByRole('button', { name: 'Open sidebar', exact: true })
  await tools.click()
  await navigation.getByRole('link', { name: 'JSON Studio' }).click()
  await tools.click()
  await navigation.getByRole('link', { name: 'API Runner' }).click()
  await expect(page.getByLabel('Request URL')).toHaveValue('')
  await expect(history).toContainText('https://example.com')
  await page.getByRole('button', { name: 'Clear history' }).click()
  await expect(history).toHaveCount(0)
})

test('displays empty and unsupported bodies, timeout, network failure, and cancellation', async ({ page }) => {
  await openRunner(page)
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await page.getByRole('button', { name: 'Load example' }).click()
  await page.route(requestPath, (route) => route.fulfill({ json: {
    ...fixtureResponse, status: 204, status_text: 'No Content', body: '', body_bytes: 0, body_state: 'empty',
  } }), { times: 1 })
  await send.click()
  await expect(page.getByText('The response has no body.')).toBeVisible()
  await page.route(requestPath, (route) => route.fulfill({ json: {
    ...fixtureResponse, body: '', body_state: 'unsupported',
  } }), { times: 1 })
  await send.click()
  await expect(page.getByText(/unsupported format/)).toBeVisible()
  await page.route(requestPath, (route) => route.fulfill({ status: 504, json: { error: { code: 'timeout', message: 'Timeout' } } }), { times: 1 })
  await send.click()
  await expect(page.getByRole('alert')).toHaveText('The request timed out.')
  await page.route(requestPath, (route) => route.abort(), { times: 1 })
  await send.click()
  await expect(page.getByRole('alert')).toContainText('Could not reach the API Runner')
  let finish = () => {}
  const pending = new Promise<void>((resolve) => { finish = resolve })
  await page.route(requestPath, async (route) => {
    await pending
    await route.fulfill({ json: fixtureResponse }).catch(() => {})
  })
  try {
    await send.click()
    await expect(page.getByText('Waiting for the upstream response…')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText('Request cancelled.')).toBeVisible()
  } finally {
    finish()
  }
})

test('keeps Browser Mode selected while Hosted Mode access changes', async ({ page }) => {
  let signedIn = false
  let eligible = false
  let remaining = 0
  await page.route('**/api/auth/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/auth/me', (route) => signedIn
    ? route.fulfill({ json: { login: 'fixture', avatar: 'https://avatars.githubusercontent.com/u/515?s=64' } })
    : route.fulfill({ status: 401 }))
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort())
  await page.route('**/api/runner/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/runner/usage', (route) => eligible
    ? route.fulfill({ json: { remaining, resetAt: '2099-01-01T00:00:00Z' } })
    : route.fulfill({ status: 403, json: { error: { code: 'beta_ineligible', message: 'Not eligible.' } } }))
  await page.goto(path)
  const browser = page.getByRole('button', { name: /Browser Mode/ })
  const hosted = page.getByRole('button', { name: 'Hosted Mode', exact: true })
  await expect(page.getByRole('link', { name: 'Continue with GitHub for Hosted Mode' })).toBeVisible()
  await expect(hosted).toBeDisabled()
  signedIn = true
  await page.reload()
  await expect(page.getByText('This account is not eligible for Hosted Mode.')).toBeVisible()
  eligible = true
  await page.reload()
  await expect(page.getByText(/Daily Hosted Mode quota exhausted/)).toBeVisible()
  await expect(browser).toHaveAttribute('aria-pressed', 'true')
  await hosted.click()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  remaining = 5
  await page.getByRole('button', { name: 'Refresh usage' }).click()
  await expect(page.getByText(/5 hosted requests remaining/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
})
