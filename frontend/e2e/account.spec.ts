import { expect, test } from '@playwright/test'

test('authentication is disabled by default and Browser Mode stays anonymous', async ({ page, request }) => {
  const status = await request.get('/api/auth/status')
  expect(await status.json()).toEqual({ enabled: false })
  expect(status.headers()['cache-control']).toBe('no-store')
  expect((await request.get('/api/auth/github/login')).status()).toBe(404)
  await page.goto('/#/workspace/api-runner')
  await expect(page.getByRole('heading', { name: 'API Runner' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Browser Mode/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toHaveCount(0)
})

test('account state follows sign-in and logout across workspace navigation', async ({ page }) => {
  await page.route('**/api/auth/status', (route) => route.fulfill({ json: { enabled: true } }))
  let signedIn = false
  await page.route('**/api/auth/me', (route) => signedIn
    ? route.fulfill({ json: { login: 'test-user', avatar: 'https://avatars.githubusercontent.com/u/515?s=64' } })
    : route.fulfill({ status: 401 }))
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort())
  await page.route('**/api/auth/github/login', (route) => {
    signedIn = true
    return route.fulfill({ status: 303, headers: { location: '/' } })
  })
  await page.route('**/api/auth/logout', (route) => {
    expect(route.request().method()).toBe('POST')
    signedIn = false
    return route.fulfill({ status: 204 })
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'Continue with GitHub' }).click()
  await expect(page.getByText('test-user', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Open Workspace' }).first().click()
  await page.setViewportSize({ width: 320, height: 720 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByText('test-user', { exact: true }).click()
  await expect(page.getByText('Signed in as test-user')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toBeVisible()
})

test('sign-in failure uses a generic message and tools remain available', async ({ page }) => {
  await page.route('**/api/auth/status', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 503 }))
  await page.goto('/?auth=failed#/workspace/api-runner')
  await expect(page.getByRole('alert')).toContainText('GitHub sign-in did not complete')
  await expect(page.getByText('Sign-in unavailable')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'API Runner' })).toBeVisible()
  await expect(page).not.toHaveURL(/auth=failed/)
})
