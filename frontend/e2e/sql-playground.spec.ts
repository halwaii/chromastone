import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const path = '/#/workspace/sql-playground'
const production = process.env.PLAYWRIGHT_PRODUCTION === '1'
const enabled = production ? process.env.VITE_SQL_PLAYGROUND_ENABLED === 'true' : process.env.VITE_SQL_PLAYGROUND_ENABLED !== 'false'

async function open(page: Page) {
  await page.goto(path)
  await expect(page.getByRole('button', { name: 'Run query' })).toBeEnabled()
}

async function run(page: Page, sql: string) {
  await page.getByLabel('SQL query', { exact: true }).fill(sql)
  const send = page.getByRole('button', { name: 'Run query' })
  await send.click()
  await expect(send).toBeEnabled({ timeout: 10000 })
}

test('keeps direct navigation and the engine gated in an unreleased build', async ({ page }) => {
  test.skip(enabled, 'Requires an unreleased build')
  const assets: string[] = []
  page.context().on('request', (req) => {
    if (/sql\.worker|\.wasm|\/SqlPlayground-/i.test(req.url())) assets.push(req.url())
  })
  await page.goto('/')
  await expect(page.getByRole('link', { name: /SQL Playground.*Coming Soon/ })).toBeVisible()
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Coming Soon' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Run query' })).toHaveCount(0)
  await page.getByRole('link', { name: 'JSON Studio', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'JSON Studio', exact: true })).toBeVisible()
  expect(assets).toEqual([])
})

test('lazy-loads local WASM, executes selected SQL by keyboard, previews schema and lays out on mobile', async ({ page, baseURL }) => {
  test.skip(!enabled, 'Requires an enabled build')
  await page.setViewportSize({ width: 320, height: 740 })
  const paths: string[] = []
  const unexpected: string[] = []
  page.context().on('request', (req) => {
    if (/sql\.worker|\.wasm|\/SqlPlayground-/i.test(req.url())) paths.push(req.url())
    if (req.method() !== 'GET' || !req.url().startsWith(baseURL!)) unexpected.push(req.url())
  })
  await page.goto('/#/workspace/json-studio')
  await expect(page.getByRole('heading', { name: 'JSON Studio', level: 1 })).toBeVisible()
  expect(paths).toEqual([])
  const wasm = page.context().waitForEvent('response', (response) =>
    response.headers()['content-type'] === 'application/wasm')
  const worker = production ? page.context().waitForEvent('response', (response) =>
    /\/assets\/sql\.worker-.*\.js$/.test(response.url())) : null
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).click()
  await page.getByRole('dialog', { name: 'Workspace sidebar' }).getByRole('link', { name: 'SQL Playground', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Run query' })).toBeEnabled()
  const wasmResponse = await wasm
  expect(wasmResponse.ok()).toBe(true)
  expect(new URL(wasmResponse.url()).origin).toBe(new URL(baseURL!).origin)
  if (worker) expect((await worker).headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval';")
  await page.getByRole('button', { name: 'Load example query' }).click()
  await page.getByRole('button', { name: 'Run query' }).click()
  await expect(page.getByRole('cell', { name: 'Theo Park' })).toBeVisible()

  const editor = page.getByLabel('SQL query', { exact: true })
  await editor.fill("SELECT 'selected' AS value;\nSELECT 'ignored';")
  await editor.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(0, element.value.indexOf('\n')))
  await editor.press('Control+Enter')
  await expect(page.getByRole('cell', { name: 'selected', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Statement 2/ })).toHaveCount(0)
  await editor.fill("SELECT 'command shortcut' AS value")
  await editor.press('Meta+Enter')
  await expect(page.getByRole('cell', { name: 'command shortcut' })).toBeVisible()
  const customers = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: /^customers/ }) })
  await customers.locator('summary').click()
  await expect(customers.getByText('PK 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Preview customers' }).click()
  await expect(page.getByRole('heading', { name: 'Preview of customers' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Mira Sen' })).toBeVisible()
  const overflow = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth }))
  expect(overflow.width, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.viewport)
  expect(await page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length,
    databases: await indexedDB.databases() }))).toEqual({ local: 0, session: 0, databases: [] })
  expect(unexpected).toEqual([])
  await page.getByRole('button', { name: 'Clear editor' }).click()
  await page.getByRole('button', { name: 'Restore query' }).first().click()
  await expect(editor).toHaveValue("SELECT 'command shortcut' AS value")
  await page.getByRole('button', { name: 'Clear history' }).click()
  await expect(page.getByRole('list', { name: 'Recent SQL queries' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear results' }).click()
  await expect(page.getByRole('region', { name: 'Result table' })).toHaveCount(0)
})

test('stops a batch, reports earlier writes, and executes real cancellation and recovery', async ({ page }) => {
  test.skip(!enabled, 'Requires an enabled build')
  await open(page)
  await run(page, "CREATE TABLE session_data(id INTEGER PRIMARY KEY); INSERT INTO session_data VALUES(7); SELECT * FROM missing; INSERT INTO session_data VALUES(8);")
  await expect(page.getByRole('alert')).toContainText('Stopped at statement 3')
  await page.getByRole('button', { name: /Statement 2/ }).click()
  await expect(page.getByText('1 row affected')).toBeVisible()
  await page.getByRole('button', { name: /Statement 3/ }).click()
  await expect(page.getByText(/no such table: missing/i)).toBeVisible()
  await expect(page.locator('summary').filter({ hasText: 'session_data' })).toBeVisible()
  await run(page, 'SELECT * FROM session_data')
  await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '8', exact: true })).toHaveCount(0)
  await page.getByLabel('SQL query', { exact: true }).fill('WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10000000000) SELECT sum(x) FROM n;')
  await page.getByRole('button', { name: 'Run query' }).click()
  await expect(page.getByText('Running SQL…')).toBeVisible()
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.accept()),
    page.getByRole('button', { name: 'Cancel execution' }).click(),
  ])
  await expect(page.getByText(/unsaved changes were discarded/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Run query' })).toBeEnabled()
  await expect(page.getByRole('list', { name: 'Recent SQL queries' })).toContainText('Cancelled')
  await expect(page.locator('summary').filter({ hasText: 'session_data' })).toHaveCount(0)
  await run(page, 'SELECT COUNT(*) AS total FROM customers')
  await expect(page.getByRole('cell', { name: '6', exact: true })).toBeVisible()

  await run(page, 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10000000000) SELECT sum(x) FROM n;')
  await expect(page.getByRole('list', { name: 'Recent SQL queries' })).toContainText('Timed out')
  await run(page, 'SELECT COUNT(*) AS total FROM customers')
  await expect(page.getByRole('cell', { name: '6', exact: true })).toBeVisible()
})

test('imports CSV locally, exports safe results and database files, and confirms replacement', async ({ page }) => {
  test.skip(!enabled, 'Requires an enabled build')
  await open(page)
  await page.locator('input[aria-label="CSV file"]').setInputFiles({ name: 'fixture.csv', mimeType: 'text/csv',
    buffer: Buffer.from('label,note\n"  =2+2","two\nlines"\n"<b>plain</b>","He said ""hi"""') })
  await page.getByLabel('CSV table name').fill('local rows')
  await page.getByRole('button', { name: 'Create table from CSV' }).click()
  await expect(page.getByText('Imported 2 rows into local rows.')).toBeVisible()
  await run(page, 'SELECT *, NULL AS missing FROM "local rows"')
  await expect(page.getByRole('cell', { name: '<b>plain</b>', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Result table' }).locator('td b')).toHaveCount(0)
  await expect(page.getByRole('cell', { name: 'NULL', exact: true })).toHaveCount(2)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy results as JSON' }).click()
  await expect.poll(() => page.evaluate(async () => JSON.parse(await navigator.clipboard.readText()).rows[0])).toEqual(['  =2+2', 'two\nlines', null])
  const csv = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export results as CSV' }).click()
  expect(await readFile((await (await csv).path())!, 'utf8')).toContain(`"'  =2+2","two\nlines","NULL"`)
  const db = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download database' }).click()
  const bytes = await readFile((await (await db).path())!)
  expect(bytes.toString('utf8', 0, 16)).toBe('SQLite format 3\0')

  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('button', { name: 'New empty database' }).click()
  await expect(page.locator('summary').filter({ hasText: 'local rows' })).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'New empty database' }).click()
  await expect(page.getByText('Empty SQLite database ready.')).toBeVisible()
  await expect(page.getByText('No tables or views to display.')).toBeVisible()
  const input = page.locator('input[aria-label="SQLite file"]')
  await input.setInputFiles({ name: 'invalid.sqlite', mimeType: 'application/vnd.sqlite3', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('alert')).toHaveText('Choose a valid SQLite database file.')
  await input.setInputFiles({ name: 'saved.sqlite', mimeType: 'application/vnd.sqlite3', buffer: bytes })
  await expect(page.getByText('SQLite database imported.')).toBeVisible()
  await run(page, 'SELECT COUNT(*) FROM "local rows"')
  await expect(page.getByRole('cell', { name: '2', exact: true })).toBeVisible()
})
