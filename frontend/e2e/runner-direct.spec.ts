import { createServer, type Server } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let origin: string
let preflights: number
let requests: Array<{ path: string; method: string; body: string; auth?: string; cookie?: string }>

test.beforeAll(async () => {
  server = createServer(async (request, response) => {
    const path = request.url ?? ''
    if (path !== '/blocked') {
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Expose-Headers', 'X-Visible')
    }
    if (request.method === 'OPTIONS') {
      preflights++
      response.setHeader('Access-Control-Allow-Methods', 'POST')
      if (!path.startsWith('/preflight-blocked')) response.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-fixture')
      response.writeHead(204).end()
      return
    }
    const chunks = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    requests.push({ path, method: request.method!, body: Buffer.concat(chunks).toString(),
      auth: request.headers.authorization, cookie: request.headers.cookie })
    response.setHeader('X-Visible', 'exposed')
    response.setHeader('X-Hidden', 'private-header')
    if (path === '/slow') return
    if (path === '/redirect') { response.writeHead(302, { Location: '/redirect-target' }).end(); return }
    if (path === '/empty') { response.writeHead(204).end(); return }
    if (path === '/binary') { response.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(Buffer.from([0, 255])); return }
    if (path === '/large') { response.writeHead(200, { 'Content-Type': 'text/plain' }).end('X'.repeat(1024 * 1024 + 500)); return }
    response.writeHead(path.startsWith('/missing') ? 404 : path.startsWith('/failure') ? 500 : 200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ fixture: true, header: request.headers['x-fixture'] }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Fixture did not bind to TCP')
  origin = 'http://127.0.0.1:' + address.port
})

test.afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

test.beforeEach(() => { preflights = 0; requests = [] })

async function open(page: Page) {
  const hosted: string[] = []
  page.context().on('request', (request) => {
    if (request.url().endsWith('/api/runner/execute')) hosted.push(request.url())
  })
  await page.goto('/#/workspace/api-runner')
  await expect(page.getByRole('button', { name: /Hosted Mode.*Coming Soon/ })).toBeDisabled()
  return hosted
}

async function send(page: Page, path: string) {
  await page.getByLabel('Request URL').fill(origin + path)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

test('sends real cross-origin GET and preflighted POST without cookies or hosted execution', async ({ page }) => {
  const hosted = await open(page)
  await page.context().addCookies([{ name: 'ambient', value: 'fixture-cookie', url: origin }])
  await page.getByRole('button', { name: 'Add parameter' }).click()
  await page.getByLabel('Parameter name 1').fill('search')
  await page.getByLabel('Parameter value 1').fill('secret query')
  await send(page, '/missing')
  await expect(page.getByText('404 Not Found')).toBeVisible()
  await page.getByText(/Response headers \(/).click()
  await expect(page.getByText('exposed', { exact: true })).toBeVisible()
  await expect(page.getByText('private-header')).toHaveCount(0)
  expect(requests[0]).toMatchObject({ path: '/missing?search=secret+query', method: 'GET', cookie: undefined })
  await expect(page.getByRole('list', { name: 'Recent requests' })).not.toContainText('secret')
  await page.getByLabel('Method', { exact: true }).selectOption('POST')
  await page.getByRole('button', { name: 'Headers', exact: true }).click()
  await page.getByRole('button', { name: 'Add header' }).click()
  await page.getByLabel('Header name 1').fill('Cookie')
  await send(page, '/failure')
  await expect(page.getByRole('alert')).toContainText('browser-managed header')
  await page.getByLabel('Header name 1').fill('X-Fixture')
  await page.getByLabel('Header value 1').fill('custom')
  await page.getByRole('button', { name: 'Auth', exact: true }).click()
  await page.getByLabel('Authentication').selectOption('Bearer Token')
  await page.getByLabel('Bearer token').fill('explicit-fixture')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByLabel('Body mode').selectOption('JSON')
  await page.getByLabel('Request body').fill('{"test":true}')
  await send(page, '/failure')
  await expect(page.getByText('500 Internal Server Error')).toBeVisible()
  await expect(page.getByLabel('Response body')).toHaveValue(/custom/)
  expect(preflights).toBe(1)
  expect(requests[1]).toMatchObject({ method: 'POST', body: '{"test":true}', auth: 'Bearer explicit-fixture', cookie: undefined })
  await page.getByLabel('Body mode').selectOption('Raw Text')
  await page.getByLabel('Request body').fill('raw fixture')
  await send(page, '/raw')
  await expect(page.getByText('200 OK')).toBeVisible()
  expect(requests[2].body).toBe('raw fixture')
  await send(page, '/preflight-blocked')
  await expect(page.getByRole('alert')).toContainText('preflight')
  expect(requests).toHaveLength(3)
  expect(hosted).toEqual([])
})

test('bounds response data and handles CORS failures, redirects, timeout and cancellation', async ({ page }) => {
  const hosted = await open(page)
  await send(page, '/blocked')
  await expect(page.getByRole('alert')).toContainText('may have reached')
  expect(requests[0].path).toBe('/blocked')
  await send(page, '/redirect')
  await expect(page.getByRole('alert')).toContainText('redirects')
  expect(requests.some(({ path }) => path === '/redirect-target')).toBe(false)
  await send(page, '/large')
  await expect(page.getByText('Capture limit reached. The response may be truncated.')).toBeVisible()
  expect((await page.getByLabel('Response body').inputValue()).length).toBe(1024 * 1024)
  await send(page, '/binary')
  await expect(page.getByText(/unsupported format/)).toBeVisible()
  await send(page, '/empty')
  await expect(page.getByText('The response has no body.')).toBeVisible()
  await send(page, '/slow')
  await expect.poll(() => requests.filter(({ path }) => path === '/slow').length).toBe(1)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Request cancelled.')).toBeVisible()
  await page.clock.install()
  await send(page, '/slow')
  await expect.poll(() => requests.filter(({ path }) => path === '/slow').length).toBe(2)
  await page.clock.fastForward(15000)
  await expect(page.getByRole('alert')).toHaveText('The request timed out.')
  expect(hosted).toEqual([])
})
