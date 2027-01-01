import { expect, test } from '@playwright/test'

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('an asset page brings up the trade form once Buy or Sell is tapped', async ({ page }) => {
    await page.goto('/ASSET')
    const side = page.getByRole('group', { name: 'Side' })
    const sell = page.getByRole('button', { name: /^Best offer/ })
    await expect(sell).toBeVisible()
    await expect(side).toBeHidden()
    await sell.click()
    await expect(side).toBeInViewport()
    await expect(side.getByRole('button', { name: 'Sell' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('a link to one trade opens with its form up', async ({ page }) => {
    await page.goto('/limit/ASSET?price=1&side=sell')
    await expect(page.getByRole('group', { name: 'Side' })).toBeVisible()
  })
})

test('a wide screen always has the form beside the asset', async ({ page }) => {
  await page.goto('/ASSET')
  await expect(page.getByRole('group', { name: 'Side' })).toBeInViewport()
})
