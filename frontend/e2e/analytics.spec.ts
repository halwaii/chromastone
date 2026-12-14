import { expect, test, type Page } from '@playwright/test'

const site = 'https://chromastone-production.up.railway.app'
const collector = 'https://gateway.umami.is/api/send'
const metadata = {
  website: '09d7654f-f37b-473a-b709-3dd75890d51e',
  hostname: new URL(site).hostname,
  url: site + '/',
}

test.afterEach(async ({ page }) => {
  // Let requests already intercepted by the page settle before its context is disposed.
  await page.unrouteAll({ behavior: 'wait' })
})

async function serveBuildAtProductionOrigin(page: Page, baseURL: string) {
  // The context routes still block external traffic while the page routes drain.
  await page.context().route(site + '/**', (route) => route.abort())
  await page.context().route(collector, (route) => route.abort())
  await page.route(site + '/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/events')) {
      await route.abort()
      return
    }
    if (url.pathname === '/api/auth/status') {
      await route.fulfill({ json: { enabled: false } })
      return
    }
    const response = await route.fetch({ url: baseURL + url.pathname + url.search })
    await route.fulfill({ response })
  })
}

test('sends only allowlisted metadata for landing and tool navigation', async ({ page, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_PRODUCTION !== '1', 'Uses the Go-served production build and CSP')
  await serveBuildAtProductionOrigin(page, baseURL!)
  const requests: unknown[] = []
  await page.route(collector, async (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    expect(await request.headerValue('referer')).toBeNull()
    expect(await request.headerValue('cookie')).toBeNull()
    requests.push(request.postDataJSON())
    await route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
  })

  const response = await page.goto(site + '/?management-token=synthetic-query#synthetic-fragment', {
    referer: 'https://example.test/synthetic-referrer?key=synthetic-secret',
  })
  const csp = response?.headers()['content-security-policy']
  expect(csp).toContain("script-src 'self';")
  expect(csp).toContain("connect-src 'self' https://gateway.umami.is/api/send;")
  await expect.poll(() => requests.length).toBe(1)

  const open = async (id: string, heading: string, count: number) => {
    await page.evaluate((tool) => { location.hash = '/workspace/' + tool }, id)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await expect.poll(() => requests.length).toBe(count)
  }
  await open('webhook-inspector', 'Webhook Inspector', 2)
  await page.getByRole('button', { name: 'Create endpoint' }).click()
  const webhook = page.getByLabel('Webhook URL')
  await expect(webhook).toHaveValue(/\/webhooks\/[a-f0-9]+$/)
  const webhookPath = new URL(await webhook.inputValue()).pathname
  expect((await page.request.post(baseURL + webhookPath, { data: 'synthetic-webhook-payload' })).status()).toBe(202)
  await page.getByRole('button', { name: 'Reveal token' }).click()
  await open('jwt-debugger', 'JWT Debugger', 3)
  await page.getByRole('button', { name: 'Load example' }).click()
  await page.getByLabel('Shared secret (UTF-8)').fill('synthetic-shared-secret')
  await open('json-studio', 'JSON Studio', 4)
  await page.getByLabel('Input', { exact: true }).fill('{"synthetic":"private-json"}')
  await open('json-studio', 'JSON Studio', 4)
  await open('encoding-toolkit', 'Encoding Toolkit', 5)
  await page.getByLabel('Input', { exact: true }).fill('synthetic-encoding-input')
  await open('regex-playground', 'Regex Playground', 6)
  await page.getByRole('textbox', { name: /^Pattern/ }).fill('synthetic-regex-pattern')
  await page.getByRole('textbox', { name: 'Test text' }).fill('synthetic-regex-text')
  await open('cron-builder', 'Cron Builder', 7)
  await page.getByRole('button', { name: 'Manual entry' }).click()
  await page.getByRole('textbox', { name: 'Cron expression' }).fill('7 13 * * 2')
  await page.evaluate(() => { location.hash = 'synthetic-second-fragment' })
  await expect(page.getByRole('heading', { name: /Your backend/ })).toBeVisible()
  await open('json-studio', 'JSON Studio', 8)

  expect(requests).toEqual([
    { type: 'event', payload: metadata },
    ...['webhook_open', 'jwt_open', 'json_open', 'encoding_open', 'regex_open', 'cron_open', 'json_open']
      .map((name) => ({ type: 'event', payload: { ...metadata, name } })),
  ])
})

test('keeps tools available when analytics is blocked or disabled', async ({ page, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_PRODUCTION !== '1', 'Uses the production bundle')
  await serveBuildAtProductionOrigin(page, baseURL!)
  let attempts = 0
  await page.route(collector, async (route) => {
    attempts++
    await route.abort('blockedbyclient')
  })
  const toolPath = '/#/workspace/json-studio'
  const useTool = async () => {
    await page.getByLabel('Input', { exact: true }).fill('{"test":true}')
    await page.getByRole('button', { name: 'Validate' }).click()
    await expect(page.getByRole('status')).toHaveText('Valid JSON.')
  }
  await page.goto(toolPath)
  await useTool()
  expect(attempts).toBe(0)

  await page.goto(site + toolPath)
  await expect.poll(() => attempts).toBe(1)
  await useTool()

  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }))
  await page.reload()
  await useTool()
  expect(attempts).toBe(1)
})

test('counts opening the enabled runner without sending source URLs or execution contents', async ({ page, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_PRODUCTION !== '1', 'Uses the production bundle')
  await serveBuildAtProductionOrigin(page, baseURL!)
  let enabled = false
  await page.route(site + '/api/runner/status', (route) => route.fulfill({ json: { enabled } }))
  const events: unknown[] = []
  await page.route(collector, async (route) => {
    expect(await route.request().headerValue('referer')).toBeNull()
    expect(await route.request().headerValue('cookie')).toBeNull()
    events.push(route.request().postDataJSON())
    await route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.goto(site + '/?private=source#' + '/workspace/api-runner')
  await expect(page.getByRole('button', { name: /Hosted Mode.*Coming Soon/ })).toBeDisabled()
  await expect.poll(() => events.length).toBe(1)
  await page.getByRole('link', { name: 'JSON Studio' }).click()
  await expect.poll(() => events.length).toBe(2)

  await page.route(site + '/api/auth/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route(site + '/api/auth/me', (route) => route.fulfill({ json: { login: 'fixture', avatar: 'https://avatars.githubusercontent.com/u/515?s=64' } }))
  await page.route(site + '/api/runner/usage', (route) => route.fulfill({ json: { remaining: 49, resetAt: '2099-01-01T00:00:00Z' } }))
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort())
  enabled = true
  await page.reload()
  await expect.poll(() => events.length).toBe(3)
  await page.getByRole('link', { name: /API Runner/ }).click()
  await expect.poll(() => events.length).toBe(4)
  await page.getByRole('button', { name: 'Hosted Mode', exact: true }).click()
  await page.route(site + '/api/runner/execute', (route) => route.fulfill({ json: {
    status: 200, status_text: 'OK', duration_ms: 20, body_bytes: 14, headers: [], body: 'private-result', body_state: 'text', truncated: false,
  } }))
  await page.getByLabel('Request URL').fill('https://example.com/private-path?key=private-query')
  await page.getByRole('button', { name: 'Auth', exact: true }).click()
  await page.getByLabel('Authentication').selectOption('Bearer Token')
  await page.getByLabel('Bearer token').fill('private-token')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByLabel('Response body')).toHaveValue('private-result')
  await page.getByRole('link', { name: 'JSON Studio' }).click()
  await expect.poll(() => events.length).toBe(5)
  expect(events).toEqual(['api_runner_open', 'json_open', 'json_open', 'api_runner_open', 'json_open']
    .map((name) => ({ type: 'event', payload: { ...metadata, name } })))
})

test('gates sql_open and excludes SQL, filenames, values and results', async ({ page, baseURL }) => {
  test.skip(process.env.PLAYWRIGHT_PRODUCTION !== '1', 'Uses the production bundle')
  // Context routing also intercepts static asset requests initiated by the dedicated worker.
  await page.context().route(site + '/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/auth/status') {
      await route.fulfill({ json: { enabled: false } })
      return
    }
    const response = await route.fetch({ url: baseURL + url.pathname + url.search })
    await route.fulfill({ response })
  })
  const events: unknown[] = []
  await page.context().route(collector, async (route) => {
    expect(await route.request().headerValue('referer')).toBeNull()
    expect(await route.request().headerValue('cookie')).toBeNull()
    events.push(route.request().postDataJSON())
    await route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const enabled = process.env.VITE_SQL_PLAYGROUND_ENABLED === 'true'
  await page.goto(site + '/?file=private-filename#/workspace/sql-playground')
  if (enabled) {
    const run = page.getByRole('button', { name: 'Run query' })
    await expect(run).toBeEnabled()
    await page.getByLabel('SQL query', { exact: true }).fill("CREATE TABLE private_table AS SELECT 'private-result' AS val; SELECT val FROM private_table;")
    await run.click()
    await page.getByRole('button', { name: /Statement 2/ }).click()
    await expect(page.getByRole('cell', { name: 'private-result' })).toBeVisible()
  } else {
    await expect(page.getByRole('heading', { name: 'Coming Soon' })).toBeVisible()
  }
  await page.getByRole('link', { name: 'JSON Studio', exact: true }).click()
  await expect.poll(() => events.length).toBe(enabled ? 2 : 1)
  expect(events).toEqual((enabled ? ['sql_open', 'json_open'] : ['json_open'])
    .map((name) => ({ type: 'event', payload: { ...metadata, name } })))

  // Block new page requests while intercepted worker and asset requests finish.
  await page.route(site + '/**', (route) => route.abort())
  await page.route(collector, (route) => route.abort())
  await page.context().unrouteAll({ behavior: 'wait' })
})
