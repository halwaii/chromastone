import { expect, test } from '@playwright/test'

test('browser-direct inspects a CORS response without contacting hosted execution', async ({ page, context }) => {
  test.skip(process.env.VITE_API_RUNNER_DIRECT_ENABLED !== 'true', 'Requires the direct-mode build')
  const target = 'https://fixture.example.com/data'
  const hosted: string[] = []
  context.on('request', (request) => {
    if (request.url().endsWith('/api/runner/execute')) hosted.push(request.url())
  })
  await context.route(target, (route) => route.fulfill({
    status: 404, json: { message: 'fixture' }, headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.goto('/#/workspace/api-runner')
  await page.getByLabel('Request URL').fill(target)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByLabel('Response body')).toHaveValue(/fixture/)
  expect(hosted).toEqual([])
  await context.unroute(target)
  await context.route(target, (route) => route.abort())
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Check HTTPS, CORS')
})
