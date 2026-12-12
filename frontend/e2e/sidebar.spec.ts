import { expect, test } from '@playwright/test'

test('collapses and restores navigation without losing tool input at desktop and phone widths', async ({ page }) => {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/workspace/json-studio')
    const editor = page.getByLabel('Input', { exact: true })
    await editor.fill('{"keep":"this"}')
    const sidebar = page.getByRole('complementary')
    const collapse = sidebar.getByRole('button', { name: 'Collapse sidebar' })
    await collapse.focus()
    await page.keyboard.press('Enter')
    const expand = sidebar.getByRole('button', { name: 'Expand sidebar' })
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('navigation', { name: 'Workspace tools' })).toBeHidden()
    await expect(editor).toHaveValue('{"keep":"this"}')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.keyboard.press('Space')
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('navigation', { name: 'Workspace tools' })).toBeVisible()
    await expect(editor).toHaveValue('{"keep":"this"}')
  }
})
