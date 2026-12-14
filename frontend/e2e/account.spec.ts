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
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/')
  const signIn = page.getByRole('link', { name: 'Continue with GitHub' })
  await expect(signIn).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await signIn.click()
  await expect(page.getByText('test-user', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Open Workspace' }).first().click()
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  const drawer = page.getByRole('dialog', { name: 'Workspace sidebar' })
  await drawer.getByRole('link', { name: 'API Runner' }).click()
  await expect(drawer).toBeHidden()
  const account = page.locator('.account-details summary')
  await expect(account).toHaveText('test-user')
  await account.focus()
  await page.keyboard.press('Enter')
  const dropdown = page.locator('.account-dropdown')
  await expect(dropdown).toContainText('Signed in as test-user')
  const bounds = (await dropdown.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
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
