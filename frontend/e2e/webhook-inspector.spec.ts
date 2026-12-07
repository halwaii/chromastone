import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const inspector = '/#/workspace/webhook-inspector'
const firstId = '1'.repeat(32)
const firstRequest = 'a'.repeat(32)
const missedRequest = 'b'.repeat(32)
const mockToken = 'm'.repeat(43)

function mockEndpoint() {
  return {
    id: firstId,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60000).toISOString(),
    webhook_path: `/webhooks/${firstId}`,
  }
}

async function create(page: Page) {
  await page.getByRole('button', { name: 'Create endpoint' }).click()
  await expect(page.getByLabel('Webhook URL')).toHaveValue(/\/webhooks\/[0-9a-f]{32}$/)
}

test('creates, copies, inspects, pages, and switches live endpoints against Go', async ({ page, context, request }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(inspector)
  await expect(page.getByRole('heading', { name: 'No endpoints connected' })).toBeVisible()
  const streamRequest = page.waitForRequest((outgoing) => outgoing.url().endsWith('/events'))
  await create(page)
  const outgoing = await streamRequest
  const headers = await outgoing.allHeaders()
  const token = headers.authorization?.replace(/^Bearer /, '') ?? ''
  expect(token.length).toBe(43)
  expect(outgoing.url().includes(token)).toBe(false)
  const tokenDisplay = page.locator('#active-token')
  expect((await tokenDisplay.textContent())?.includes(token)).toBe(false)
  const reveal = page.getByRole('button', { name: 'Reveal token' })
  await reveal.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Hide token' })).toBeFocused()
  expect((await tokenDisplay.textContent()) === token).toBe(true)
  await page.getByRole('button', { name: 'Copy token' }).click()
  expect((await page.evaluate(() => navigator.clipboard.readText())) === token).toBe(true)
  await page.getByRole('button', { name: 'Hide token' }).click()
  expect((await tokenDisplay.textContent())?.includes(token)).toBe(false)
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No captured requests' })).toBeVisible()
  const webhookURL = await page.getByLabel('Webhook URL').inputValue()
  const endpointId = await page.getByLabel('Active endpoint').inputValue()
  await page.getByRole('button', { name: 'Copy URL' }).click()
  await expect(page.getByText('Webhook URL copied.')).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())) === webhookURL).toBe(true)
  await page.getByRole('button', { name: 'Check endpoint' }).click()
  await expect(page.getByText('Endpoint verified.')).toBeVisible()

  const unsafe = '<img src=x onerror="window.payloadRan=1">'
  const delivery = await request.post(`${webhookURL}?label=first&label=second`, {
    data: unsafe, headers: { 'Content-Type': 'text/plain', 'X-Received': unsafe },
  })
  expect(delivery.status()).toBe(202)
  const { request_id: capturedId } = await delivery.json() as { request_id: string }
  const requestRow = page.getByRole('button', { name: `Inspect request ${capturedId}` })
  await requestRow.click()
  await expect(page.getByRole('heading', { name: 'Request details' })).toBeFocused()
  await expect(page.getByLabel('Captured body')).toHaveText(unsafe)
  await expect(page.locator('.request-detail img')).toHaveCount(0)
  await page.getByRole('button', { name: 'Headers' }).click()
  await expect(page.getByText('X-Received', { exact: true })).toBeVisible()
  await expect(page.locator('.request-fields')).toContainText(unsafe)
  await page.getByRole('button', { name: 'Query' }).click()
  await expect(page.locator('.request-fields')).toContainText('first')
  await expect(page.locator('.request-fields')).toContainText('second')
  await page.getByRole('button', { name: 'Close request details' }).click()
  await expect(requestRow).toBeFocused()

  const rawJSON = '{"large":12345678901234567890,"text":"<em>captured</em>"}'
  const jsonDelivery = await request.post(webhookURL, { data: rawJSON, headers: { 'Content-Type': 'application/json' } })
  expect(jsonDelivery.status()).toBe(202)
  const { request_id: jsonId } = await jsonDelivery.json() as { request_id: string }
  await page.getByRole('button', { name: `Inspect request ${jsonId}` }).click()
  await expect(page.getByText('Formatted JSON', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Captured body')).toContainText('12345678901234567890')
  await expect(page.locator('.request-detail em')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show raw' }).click()
  await expect(page.getByLabel('Captured body')).toHaveText(rawJSON)
  await page.getByRole('button', { name: 'Copy body' }).click()
  expect((await page.evaluate(() => navigator.clipboard.readText())) === rawJSON).toBe(true)
  await page.getByRole('button', { name: 'Close request details' }).click()

  for (let index = 0; index < 9; index++) {
    expect((await request.post(webhookURL, { data: 'extra request' })).status()).toBe(202)
  }
  await expect(page.getByText('1–10 of 11')).toBeVisible()
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('button', { name: `Inspect request ${capturedId}` })).toBeVisible()
  await expect(page.getByText('11–11 of 11')).toBeVisible()

  await page.getByRole('button', { name: 'Create endpoint' }).click()
  await expect(page.getByLabel('Webhook URL')).not.toHaveValue(webhookURL)
  await expect(page.getByRole('heading', { name: 'No captured requests' })).toBeVisible()
  await page.getByRole('button', { name: 'Forget locally' }).click()
  await expect(page.getByLabel('Active endpoint')).toHaveValue(endpointId)
  await expect(page.getByText('1–10 of 11')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const credentialsInStorage = await page.evaluate((secret) => {
    return [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie]
      .some((value) => value.includes(secret))
  }, token)
  expect(credentialsInStorage).toBe(false)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No endpoints connected' })).toBeVisible()
  await page.getByRole('button', { name: 'Connect existing' }).click()
  await page.getByLabel('Endpoint ID').fill(endpointId)
  await page.getByLabel('Management token').fill(token)
  await page.getByRole('button', { name: 'Connect endpoint' }).click()
  await expect(page.getByText('1–10 of 11')).toBeVisible()
})

test('resubscribes with bearer auth and reconciles a missed request without duplicates', async ({ page }) => {
  const endpoint = mockEndpoint()
  const a = { id: firstRequest, method: 'POST', received_at: endpoint.created_at, body_size_bytes: 4 }
  const b = { ...a, id: missedRequest, received_at: new Date(Date.now() + 1000).toISOString() }
  let connections = 0
  const headers: boolean[] = []
  await page.route('**/api/endpoints', (route) => route.fulfill({
    status: 201, json: { endpoint, management_token: mockToken },
  }))
  await page.route('**/api/endpoints/*/events', async (route) => {
    connections++
    headers.push((await route.request().allHeaders()).authorization === `Bearer ${mockToken}`)
    await route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: `: connected\n\nevent: request\ndata: ${JSON.stringify(a)}\n\n`,
    })
  })
  await page.route('**/api/endpoints/*/requests?*', (route) => route.fulfill({
    json: { requests: connections <= 1 ? [a] : [b, a] },
  }))
  await page.goto(inspector)
  await create(page)
  await expect(page.getByRole('button', { name: `Inspect request ${firstRequest}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Inspect request ${missedRequest}` })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Inspect request / })).toHaveCount(2)
  expect(connections).toBeGreaterThanOrEqual(2)
  expect(headers.every(Boolean)).toBe(true)
})

test('shows a loading state, rejects invalid responses, and reports expired endpoints', async ({ page }) => {
  const endpoint = mockEndpoint()
  let creates = 0
  let releaseCreate = () => {}
  const allowCreate = new Promise<void>((resolve) => { releaseCreate = resolve })
  await page.route('**/api/endpoints', async (route) => {
    creates++
    if (creates === 1) {
      await allowCreate
      await route.fulfill({ status: 201, json: { endpoint: { ...endpoint, webhook_path: 'https://example.invalid' }, management_token: mockToken } })
      return
    }
    await route.fulfill({ status: 201, json: { endpoint, management_token: mockToken } })
  })
  await page.route('**/api/endpoints/*/events', (route) => route.fulfill({
    status: 410, json: { error: { code: 'endpoint_expired', message: 'endpoint has expired' } },
  }))
  await page.goto(inspector)
  await page.getByRole('button', { name: 'Create endpoint' }).click()
  await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
  releaseCreate()
  await expect(page.getByRole('alert')).toHaveText('The backend returned an unexpected response.')
  await expect(page.getByRole('heading', { name: 'No endpoints connected' })).toBeVisible()
  await create(page)
  await expect(page.getByRole('alert')).toContainText('Create a new endpoint and update the URL in your sender.')
})
