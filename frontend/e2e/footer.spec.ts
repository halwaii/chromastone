import { expect, test } from '@playwright/test'

test('shows creator links, feedback, and privacy at desktop and mobile widths', async ({ page }) => {
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  const github = footer.getByRole('link', { name: /Jay on GitHub/ })
  const x = footer.getByRole('link', { name: /Reach out on X/ })
  const privacy = footer.getByRole('link', { name: 'Privacy and retention' })

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(footer.getByText('Built by Jay')).toBeVisible()
    await expect(footer.locator('p')).toHaveText('Have feedback, found a bug, or want to suggest a tool? Reach out on X.')
    await expect(github).toHaveAttribute('href', 'https://github.com/halwaii')
    await expect(x).toHaveAttribute('href', 'https://x.com/xlr8_jay')
    await expect(footer.locator('a[href="https://github.com/halwaii/chromastone"]')).toHaveCount(0)
    await expect(privacy).toHaveAttribute('href', '/privacy')
    for (const link of [github, x]) {
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      await expect(link.locator('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    await x.focus()
    await page.keyboard.press('Tab')
    await expect(privacy).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(github).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
